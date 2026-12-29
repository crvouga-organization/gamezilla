import type { Change } from '@product/command-contents-harness/database';
import { peopleNamedIn } from '@product/command-contents-harness/people-concerned';
import type { Breach, Case, CommandInvariant, Evidence } from './cases';
import {
  atEveryMoment,
  casesIn,
  effectsIn,
  firstOf,
  firstProblem,
  inTheEnd,
  isOwnNote,
  REFUSAL_NOTICES,
  receiptProblem,
} from './cases';
import { ANNOUNCED_CHANGES, KEPT_LISTS } from './kept-lists';
import type { Moment } from './moments';
import { isAlone, isRefusedFor, isUpToSomebodyElse } from './moments';
import { leftBehind, lostFromTheCopy } from './personal-data';
import { toldAs } from './product-server';
import { PUZZLE_INVARIANTS } from './puzzle-ratings';
import { rightFor } from './rights';
import type { World } from './world';

const STEP = {
  timing: 'step',
  domain: 'persistence',
  needs: ['virtualTime'],
} as const;
const RIGHTS = { ...STEP, domain: 'auth' } as const;
const SETTLED = { ...STEP, timing: 'settled' } as const;

function kindOf({ before, after }: Change): string {
  if (after === null) return 'removed';
  return before === null ? 'added' : 'changed';
}

const toldOf = (effects: readonly Change[]): string =>
  effects.map((change) => `${kindOf(change)} in ${change.table}`).join(', ');

const effectsOfOne = (moment: Moment): readonly Change[] =>
  isAlone(moment) ? effectsIn(moment) : [];

const isForbidden = ({ moment, decision }: Case): boolean =>
  moment.kind === 'saves' && decision.answer === 'no';

function takenAnyway({ moment, isApplied, told, decision }: Case): Evidence {
  const { who, rule } = decision;
  const effects = effectsOfOne(moment);
  const isTaken = (isApplied && rule !== 'role') || effects.length > 0;
  return isTaken
    ? `${who} may do this, but it was ${told}: ${toldOf(effects) || 'no change'}`
    : null;
}

const effectWithoutTheRight = (found: Case): Evidence =>
  isForbidden(found) && found.decision.rule !== 'proof'
    ? takenAnyway(found)
    : null;

const effectWithoutProof = (found: Case): Evidence =>
  isForbidden(found) && found.decision.rule === 'proof'
    ? takenAnyway(found)
    : null;

function wrongReason(found: Case): Evidence {
  const { envelope, verdict, answer, decision, told } = found;
  const { rule, who, refusals } = decision;
  if (!isForbidden(found) || rule === 'role' || answer.status >= 500)
    return null;
  if (rule === 'account')
    return answer.status === 401
      ? null
      : `${who} may do this, but the answer was ${told}`;
  const { name } = rightFor(envelope.name);
  const isTold = isRefusedFor(verdict, refusals) && told.includes(name);
  return isTold || !found.isValid
    ? null
    : `the answer should say ${refusals.join(' or ')} for ${name}, but was ${told}`;
}

const isDecidedByTheState = ({ moment, envelope, isLeaving }: Case): boolean =>
  !isAlone(moment) &&
  (isLeaving || rightFor(envelope.name).crowd === 'everybody');

function turnedAway(found: Case): Evidence {
  const { moment, envelope, verdict, answer, decision, told } = found;
  if (moment.kind !== 'saves' || decision.answer !== 'yes' || found.isModified)
    return null;
  if (isUpToSomebodyElse(envelope.name, told) || isDecidedByTheState(found))
    return null;
  return (answer.status === 401 && !found.isLeaving) ||
    isRefusedFor(verdict, decision.refusals)
    ? `this person may do this, but was told ${told}`
    : null;
}

export const RIGHTS_INVARIANTS: readonly CommandInvariant[] = [
  REFUSAL_NOTICES,
  {
    ...RIGHTS,
    id: 'commands.only-the-entitled-have-an-effect',
    contract:
      'Somebody without the right that a command needs, or who is not the person the thing belongs to, changes nothing by sending it.',
    guarantee: 'safety',
    scope: 'every command, sent by every kind of person',
    severity: 'critical',
    evidence: 'who sent the command, who may send it and what changed',
    basis: 'product/billing/specs/access.dmn',
    trust: 'proven',
    ...atEveryMoment('somebody without the right has an effect', (moment) =>
      firstProblem(moment, effectWithoutTheRight)
    ),
  },
  {
    ...RIGHTS,
    id: 'commands.private-requests-need-a-recent-proof',
    contract:
      'Deleting the account and asking for a copy of all personal data need a sign-in that is less than ten minutes old.',
    guarantee: 'safety',
    scope: 'account deletion and personal data export',
    severity: 'critical',
    evidence: 'the answer and what changed',
    basis: 'product/profile/specs/privacy-access.dmn',
    trust: 'proven',
    ...atEveryMoment('an old sign-in was enough', (moment) =>
      firstProblem(moment, effectWithoutProof)
    ),
  },
  {
    ...RIGHTS,
    id: 'commands.the-refused-hear-why',
    contract:
      'Whoever lacks the right hears the reason that the decision table gives: an account is needed, this person may not do it, or the sign-in is too old.',
    guarantee: 'safety',
    scope: 'every command that needs a right',
    severity: 'medium',
    evidence: 'the expected reason and the answer',
    basis: 'product/billing/specs/access.dmn',
    trust: 'proven',
    ...atEveryMoment('the refusal gives another reason', (moment) =>
      firstProblem(moment, wrongReason)
    ),
  },
  {
    ...RIGHTS,
    id: 'commands.the-entitled-are-not-turned-away',
    contract:
      'Whoever has the right and owns the thing is never told that an account, a right or a new sign-in is missing.',
    guarantee: 'safety',
    scope: 'every command as the app sends it, by a person who may send it',
    severity: 'high',
    evidence: 'the answer to somebody who has the right',
    basis: 'product/billing/specs/access.dmn',
    trust: 'proven',
    ...atEveryMoment('somebody with the right was turned away', (moment) =>
      firstProblem(moment, turnedAway)
    ),
  },
];

const NEVER_A_REASON: ReadonlySet<string> = new Set([
  'NONDETERMINISTIC_SQL',
  'UNCLASSIFIABLE_SQL',
  'NO_HARD_DELETE',
  'READ_ONLY_TABLE',
  'OPERATION_IDENTITY_CONFLICT',
  'UNKNOWN_MUTATION',
  'undeclared_action',
]);
const INVALID = 'INVALID_ARGS';
const POLITE_REFUSALS: ReadonlySet<number> = new Set([400, 403, 413]);

function isExpectedStatus(found: Case): boolean {
  const { answer, isModified, isLeaving, decision } = found;
  const { status } = answer;
  if (status === 401) return decision.rule === 'account' || isLeaving;
  return status === 200 || (isModified && POLITE_REFUSALS.has(status));
}

function isExplained({ verdict, isValid, isModified }: Case): boolean {
  const { status, code, message } = verdict ?? {};
  if (status !== 'rejected' || !code || !message) return false;
  return code === INVALID ? isModified || !isValid : !NEVER_A_REASON.has(code);
}

function noDeclaredAnswer(found: Case): Evidence {
  const { answer, isApplied, verdict, told } = found;
  if (!isExpectedStatus(found)) return `HTTP ${String(answer.status)}`;
  if (answer.status !== 200 || isApplied || isExplained(found)) return null;
  return verdict === null ? `no verdict in ${answer.text}` : `answered ${told}`;
}

const causeOf = ({ answer, envelope, verdict }: Case): string =>
  answer.status === 200
    ? `${envelope.name} ${verdict?.code ?? 'without a verdict'}`
    : `HTTP ${String(answer.status)} ${answer.text}`;

const unexplained = (moment: Moment): Breach =>
  firstProblem(
    moment,
    (found) => (found.isModified ? null : noDeclaredAnswer(found)),
    causeOf
  );

function harmOfAnOddRequest(found: Case): Evidence {
  const { moment, answer, isModified } = found;
  if (moment.kind !== 'saves' || !isModified) return null;
  if (answer.status < 500) return noDeclaredAnswer(found);
  const effects = effectsOfOne(moment);
  return effects.length > 0
    ? `HTTP ${String(answer.status)}, but ${toldOf(effects)}`
    : null;
}

function repeatedDifferently(found: Case): Evidence {
  const { moment, envelope, verdict, answer, told } = found;
  const first = moment.answeredBefore.get(envelope.id);
  if (first === undefined || answer.status === 401) return null;
  const isSame =
    verdict !== null &&
    verdict.status === first.status &&
    verdict.code === first.code &&
    verdict.message === first.message;
  return isSame ? null : `first ${toldAs(first, answer)}, later ${told}`;
}

const namesIn = ({ reactions }: Moment): string =>
  reactions
    .flatMap(({ delivery }) => delivery.envelopes.map(({ name }) => name))
    .join(', ');

function effectOf(cause: string, effects: readonly Change[]): Breach {
  const [first] = effects;
  return first === undefined
    ? null
    : { place: toldOf([first]), text: `${cause}: ${toldOf(effects)}` };
}

function secondEffect(moment: Moment): Breach {
  const { kind, reactions, answeredBefore, changes, unlike } = moment;
  const isRepeated = reactions.every(({ delivery }) =>
    delivery.envelopes.every(({ id }) => answeredBefore.has(id))
  );
  if (kind !== 'again' || !isRepeated) return null;
  if (unlike !== null) return firstOf(unlike);
  return effectOf(
    `${namesIn(moment)} sent again`,
    changes.filter((change) => change.before === null || !isOwnNote(change))
  );
}

const isRefused = ({ isApplied, isLeaving, answer }: Case): boolean =>
  !(isApplied || isLeaving || answer.status === 0 || answer.status >= 500);

function traceOfARefusal(moment: Moment): Breach {
  const cases = moment.kind === 'background' ? [] : casesIn(moment);
  const areRefused = cases.length > 0 && cases.every(isRefused);
  if (!areRefused) return null;
  const answers = cases.map(
    ({ envelope, told }) => `${envelope.name}: ${told}`
  );
  return effectOf(answers.join('; '), effectsIn(moment));
}

function strangersRow(moment: Moment, { people }: World): Breach {
  if (moment.kind !== 'saves') return null;
  const strange = effectsIn(moment).flatMap(({ table, before, after }) => {
    const named = [...peopleNamedIn(people, [before, after])];
    const isAllowed =
      named.length === 0 || named.some((person) => moment.involved.has(person));
    return isAllowed
      ? []
      : [{ place: table, text: `${table} of ${named.join(' and ')}` }];
  });
  const senders = moment.reactions.map(({ delivery }) => delivery.device.name);
  const by = `${namesIn(moment)} by ${senders.join(', ')} changed`;
  return firstOf(
    strange.map(({ place, text }) => ({ place, text: `${by} ${text}` }))
  );
}

const SAVES: readonly CommandInvariant[] = [
  {
    ...STEP,
    id: 'commands.verdict-matches-receipt',
    contract:
      'Every verdict has exactly one committed receipt for the same command, device and sequence. A refusal keeps its code and message, and an applied command has no refusal.',
    guarantee: 'transaction',
    scope: 'each verdict in the response, including batches and redelivery',
    severity: 'critical',
    evidence: 'the answer and the committed receipt and refusal rows',
    basis:
      'platform/sync-engine/sync-engine-harness/tests/mixed-batch-rollback.test.ts',
    trust: 'proven',
    ...atEveryMoment('a verdict differs from the committed receipt', (moment) =>
      firstProblem(moment, receiptProblem)
    ),
  },
  {
    ...STEP,
    id: 'commands.every-save-gets-a-declared-answer',
    contract:
      'Every command that the app can send is accepted or refused with a code and a sentence for the person, never with an unexpected error or without an answer.',
    guarantee: 'safety',
    scope: 'every command with arguments its schema accepts',
    severity: 'high',
    evidence: 'the answer after four tries',
    basis: 'product/app-shell/specs/request-success.openslo.yaml',
    trust: 'proven',
    ...atEveryMoment('a save got no declared answer', unexplained),
  },
  {
    ...STEP,
    id: 'commands.odd-requests-do-no-harm',
    contract:
      'A command that only a modified client can send is accepted, refused with a code and a sentence, or ends in an unexpected error that changes nothing. A declared answer is promised only for what the app itself sends.',
    guarantee: 'safety',
    scope: 'every command with arguments the app never sends',
    severity: 'medium',
    evidence: 'the answer after four tries and what changed',
    basis:
      'product/app-shell/command-scenarios-harness/tests/command-outcomes.test.ts',
    trust: 'proven',
    ...atEveryMoment('an odd request did harm', (moment) =>
      firstProblem(moment, harmOfAnOddRequest, causeOf)
    ),
  },
  {
    ...STEP,
    id: 'commands.sent-again-changes-nothing',
    contract:
      'A command that arrives again with the same id, however late, changes nothing further and gets the answer it got before. It may finish work that its first arrival left undone, with the same result as a background round.',
    guarantee: 'safety',
    scope: 'every command',
    severity: 'critical',
    evidence: 'the first and the later answer, or what changed',
    basis: 'platform/sync-engine/specs/notes-saved-once.feature',
    trust: 'proven',
    ...atEveryMoment(
      'a command that arrived again had an effect or another answer',
      (moment) =>
        secondEffect(moment) ?? firstProblem(moment, repeatedDifferently)
    ),
  },
  {
    ...STEP,
    id: 'commands.refusal-leaves-no-trace',
    contract:
      'A refused command changes nothing apart from the record of the refusal.',
    guarantee: 'transaction',
    scope: 'every refused command',
    severity: 'critical',
    evidence: 'the refusal and what changed',
    basis: 'platform/sync-engine/specs/note-refused-edits.feature',
    trust: 'proven',
    ...atEveryMoment('a refused command left a trace', traceOfARefusal),
  },
  {
    ...STEP,
    id: 'commands.bystanders-stay-untouched',
    contract:
      'A command changes no row that belongs only to people who neither sent it nor are concerned by what it names.',
    guarantee: 'safety',
    scope: 'every accepted command',
    severity: 'critical',
    evidence: 'the changed rows and the people they name',
    basis:
      'product/app-shell/command-scenarios-harness/tests/command-outcomes.test.ts',
    trust: 'proven',
    ...atEveryMoment('a command changed what belongs to others', strangersRow),
  },
];

function crash(moment: Moment): Breach {
  const { failures, kind, trouble } = moment;
  const [first] = failures;
  if (first === undefined || trouble !== 'none') return null;
  const isRound = kind === 'background';
  const text = isRound ? 'a background round' : `after ${namesIn(moment)}`;
  return { place: first, text };
}

function unheardFailure({ unheard }: World): Breach {
  const [first] = unheard;
  return first === undefined
    ? null
    : { place: first, text: `${String(unheard.length)} in all` };
}

const COURSE: readonly CommandInvariant[] = [
  {
    ...STEP,
    id: 'commands.overlapping-saves-act-in-turn',
    contract:
      'Commands that are saved at the same moment, or together in one request, end with stored data and with answers that they could also have had one after another. Work that follows them may wait until all are saved. Rooms hear of them afterwards and are not part of this promise.',
    guarantee: 'transaction',
    scope: 'up to four commands at once',
    severity: 'high',
    evidence: 'the differences from the closest order',
    basis:
      'product/app-shell/command-scenarios-harness/tests/command-outcomes.test.ts',
    trust: 'proven',
    ...atEveryMoment(
      'saves at the same moment had an effect that no order has',
      ({ kind, unlike, trouble }) =>
        kind === 'saves' && trouble === 'none' ? firstOf(unlike) : null
    ),
  },
  {
    ...STEP,
    id: 'commands.trouble-changes-no-outcome',
    contract:
      'A lost answer, a request that arrives twice, a repeated transaction or a stopped worker leaves the same state and the same answer as an undisturbed save.',
    guarantee: 'recovery',
    scope:
      'every disturbed save or background round, including a stop on the first retry',
    severity: 'critical',
    evidence: 'the differences from the undisturbed course',
    basis: 'platform/sync-engine/specs/notes-saved-once.feature',
    trust: 'proven',
    ...atEveryMoment(
      'trouble changed what a save or a background round does',
      ({ unlike, trouble }) => (trouble === 'none' ? null : firstOf(unlike))
    ),
  },
  {
    ...STEP,
    id: 'commands.follow-up-work-never-crashes',
    contract:
      'What the server does after an answer and in the background ends without an unexpected error when nothing disturbs it.',
    guarantee: 'safety',
    scope: 'work after the answer and every background round',
    severity: 'high',
    evidence: 'the errors',
    basis: 'product/app-shell/specs/background-work.openslo.yaml',
    trust: 'proven',
    ...atEveryMoment(
      'work after the answer or in the background crashed',
      crash
    ),
  },
  {
    ...STEP,
    id: 'commands.no-failure-goes-unheard',
    contract:
      'Every failing piece of work has somebody who waits for it, so no failure is lost.',
    guarantee: 'safety',
    scope: 'everything the server does',
    severity: 'low',
    evidence: 'the failures nobody waited for',
    basis:
      'product/app-shell/command-scenarios-harness/tests/command-outcomes.test.ts',
    trust: 'proven',
    ...inTheEnd('a failure had nobody who waited for it', unheardFailure),
  },
];

const END: readonly CommandInvariant[] = [
  {
    ...SETTLED,
    id: 'commands.accepted-work-finishes',
    contract:
      'Work that an accepted command leaves for later is done within a quarter of an hour once nothing disturbs the server any more.',
    guarantee: 'eventual',
    scope: 'deliveries of the outbox and commands the server carries out later',
    severity: 'high',
    evidence: 'the unfinished work',
    basis: 'product/app-shell/specs/background-work.openslo.yaml',
    trust: 'proven',
    ...inTheEnd('accepted work is never done', ({ memory }) =>
      firstOf(memory.ending.unfinished)
    ),
  },
  {
    ...SETTLED,
    id: 'commands.bystanders-keep-their-data',
    contract:
      'The personal data that a person can export stays the same as long as no command concerns this person.',
    guarantee: 'safety',
    scope: 'every person whom no command concerned',
    severity: 'critical',
    evidence: 'the part of the export that differs',
    basis:
      'product/app-shell/command-scenarios-harness/tests/command-outcomes.test.ts',
    trust: 'proven',
    ...inTheEnd('the data of a bystander changed', ({ memory }) =>
      firstOf(memory.ending.altered)
    ),
  },
  {
    ...SETTLED,
    id: 'commands.export-holds-what-was-written',
    contract:
      'A copy of the personal data contains every text that the person wrote and that the product still keeps.',
    guarantee: 'safety',
    scope: 'everything a person wrote with any command in the app',
    severity: 'high',
    evidence: 'the missing texts and where they are kept',
    basis: 'product/profile/specs/personal-data-export.feature',
    trust: 'proven',
    ...inTheEnd('the copy lacks what the person wrote', ({ memory }) =>
      memory.ending.farewell === null
        ? null
        : lostFromTheCopy(memory.ending.farewell)
    ),
  },
  {
    ...SETTLED,
    id: 'commands.deleted-person-leaves-nothing',
    contract:
      'Thirty days after somebody deleted the account, nothing that this person wrote and no address of this person is kept anywhere.',
    guarantee: 'safety',
    scope: 'what the app itself sent, in the database, the files and the rooms',
    severity: 'critical',
    evidence: 'where the person is still named',
    basis: 'product/profile/specs/personal-data-retention.feature',
    trust: 'proven',
    ...inTheEnd('a deleted person is still named', ({ memory }) =>
      memory.ending.farewell === null
        ? null
        : leftBehind(memory.ending.farewell)
    ),
  },
];

export const COMMAND_INVARIANTS: readonly CommandInvariant[] = [
  ...RIGHTS_INVARIANTS,
  ...SAVES,
  ...COURSE,
  ...END,
  KEPT_LISTS,
  ANNOUNCED_CHANGES,
  ...PUZZLE_INVARIANTS,
];
