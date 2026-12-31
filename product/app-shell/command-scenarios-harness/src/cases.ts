import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type {
  Change,
  Row,
  Trace,
} from '@product/command-contents-harness/database';
import { REFUSALS, rowsOf } from '@product/command-contents-harness/database';
import type { Device } from '@product/command-contents-harness/people';
import type { Answer } from '@product/command-contents-harness/phones';
import { commandNamed, fieldsIn } from './commands';
import type { Moment } from './moments';
import { isAlone } from './moments';
import type { Envelope, Verdict } from './product-server';
import { APPLIED, toldAs } from './product-server';
import type { Decision } from './rights';
import { decisionOn } from './rights';
import type { World } from './world';

export type CommandInvariant = SystemInvariant<World>;
export type Evidence = string | null;
export type Breach = Trace | null;
type Check = Pick<CommandInvariant, 'check'>;

const LONGEST_EVIDENCE = 600;

function reportTo(claim: string, breach: Breach): void {
  if (breach !== null)
    throw new BrokenContract(
      `${claim}: ${breach.place}`,
      breach.text.slice(0, LONGEST_EVIDENCE)
    );
}

export function firstOf(found: readonly Trace[] | null): Breach {
  const traces = found ?? [];
  const [first] = traces;
  return first === undefined
    ? null
    : { place: first.place, text: traces.map(({ text }) => text).join('\n') };
}

export function atEveryMoment(
  claim: string,
  breachIn: (moment: Moment, world: World) => Breach
): Check {
  const judged = new WeakMap<World, number>();
  return {
    check: ({ surface: world }) => {
      const { moments } = world;
      const from = judged.get(world) ?? 0;
      judged.set(world, moments.length);
      for (const moment of moments.slice(from))
        reportTo(claim, breachIn(moment, world));
    },
  };
}

export function inTheEnd(
  claim: string,
  breachIn: (world: World) => Breach
): Check {
  return {
    check: ({ surface: world }) => reportTo(claim, breachIn(world)),
  };
}

const OWN_NOTES_OF_THE_SERVER =
  /^(sync_engine_(mutations_applied|write_rejections|observability_events|topic_seq)|client_config)$/;

type Housekeeping = {
  readonly table: string;
  readonly reason: string;
  readonly isIt: (change: Change, moment: Moment) => boolean;
};

const isOver = (end: unknown, now: unknown): boolean =>
  typeof end === 'string' &&
  typeof now === 'string' &&
  Date.parse(end) <= Date.parse(now);

const appliedMembers = (moment: Moment): ReadonlySet<string> =>
  new Set(
    moment.reactions.flatMap(({ delivery, verdicts }) =>
      [...verdicts.values()].some(({ status }) => status === APPLIED)
        ? [delivery.device.member]
        : []
    )
  );

function isForgottenMatch(change: Change, moment: Moment): boolean {
  if (change.before === null || change.after !== null) return false;
  const matchId = change.before['match_id'];
  if (typeof matchId !== 'string') return false;
  const senders = appliedMembers(moment);
  if (senders.size === 0) return false;
  const members = [
    ...(moment.before.get('matchmaking_matched')?.values() ?? []),
  ].filter((row) => row['match_id'] === matchId);
  if (!members.some((row) => senders.has(String(row['owner_id'])))) {
    return false;
  }
  const memberIds = new Set(members.map((row) => row['id']));
  const owners = moment.after.get('matchmaking_owners')?.values() ?? [];
  return [...owners].every((row) => !memberIds.has(row['current_id']));
}

export const HOUSEKEEPING: readonly Housekeeping[] = [
  {
    table: 'sync_engine_operations',
    reason:
      'Whoever asks for work that only the server does also closes the work of anybody whose time is over.',
    isIt: ({ before, after }) =>
      after?.['error_code'] === 'OPERATION_EXPIRED' &&
      isOver(before?.['expires_at'], after['updated_at']),
  },
  {
    table: 'sync_engine_operations',
    reason:
      'Whoever asks for work that only the server does also removes every link whose time is over.',
    isIt: ({ before, after }) =>
      after?.['action'] === null &&
      before?.['status'] === after['status'] &&
      isOver(before?.['action_expires_at'], after['updated_at']),
  },
  {
    table: 'matchmaking_owners',
    reason:
      'A row without a search only makes two saves about the same player wait for each other.',
    isIt: ({ before, after }) =>
      before === null && after?.['current_id'] === null,
  },
  {
    table: 'matchmaking_matched',
    reason:
      'Whoever searches again forgets a finished match once nobody in it still holds that search.',
    isIt: isForgottenMatch,
  },
];

export const isOwnNote = (change: Change, moment: Moment): boolean =>
  OWN_NOTES_OF_THE_SERVER.test(change.table) ||
  HOUSEKEEPING.some(
    ({ table, isIt }) => table === change.table && isIt(change, moment)
  );

export const effectsIn = (moment: Moment): readonly Change[] =>
  moment.changes.filter((change) => !isOwnNote(change, moment));

export type Case = {
  readonly moment: Moment;
  readonly device: Device;
  readonly envelope: Envelope;
  readonly isModified: boolean;
  readonly isValid: boolean;
  readonly isLeaving: boolean;
  readonly answer: Answer;
  readonly verdict: Verdict | null;
  readonly isApplied: boolean;
  readonly told: string;
  readonly decision: Decision;
};

function isValid({ name, args }: Envelope): boolean {
  return commandNamed(name).isValid(JSON.parse(args));
}

export function casesIn(moment: Moment): readonly Case[] {
  const { before, after, fromMs, untilMs, goneBefore, goneAfter } = moment;
  const together = !isAlone(moment);
  return moment.reactions.flatMap(({ delivery, answer, verdicts }) => {
    const { device, signIn, isModified, envelopes } = delivery;
    const isGone = goneBefore.has(device.person);
    const proofAgesMs =
      signIn === null ? [] : [fromMs - signIn.atMs, untilMs - signIn.atMs];
    return envelopes.map((envelope) => {
      const verdict = verdicts.get(envelope.id) ?? null;
      const { name: command, args } = envelope;
      return {
        moment,
        device,
        envelope,
        isModified,
        isValid: isValid(envelope),
        isLeaving: goneAfter.has(device.person) && !isGone,
        answer,
        verdict,
        isApplied: verdict?.status === APPLIED,
        told: toldAs(verdict, answer),
        decision: decisionOn({
          nowMs: fromMs,
          before,
          ...(together ? { after } : {}),
          device,
          command,
          args: fieldsIn(args),
          isGone,
          proofAgesMs,
        }),
      };
    });
  });
}

const commandIn = ({ envelope }: Case): string => envelope.name;

export function firstProblem(
  moment: Moment,
  problemIn: (found: Case) => Evidence,
  placeOf: (found: Case) => string = commandIn
): Breach {
  for (const found of casesIn(moment)) {
    const problem = problemIn(found);
    if (problem !== null)
      return {
        place: placeOf(found),
        text: `${found.envelope.name} by ${found.device.name}: ${problem}`,
      };
  }
  return null;
}

function receiptRows({ moment, envelope }: Case, table: string) {
  return [...(moment.after.get(table)?.values() ?? [])].filter(
    (row) => row['mutation_id'] === envelope.id && row['deleted_at'] === null
  );
}

export function receiptProblem(found: Case): Evidence {
  const { envelope, verdict } = found;
  if (verdict === null) return null;
  const receipts = receiptRows(found, 'sync_engine_mutations_applied');
  const [receipt] = receipts;
  if (receipts.length !== 1 || receipt === undefined)
    return `answered ${verdict.status} with ${String(receipts.length)} receipts`;
  if (
    receipt['status'] !== verdict.status ||
    receipt['client_id'] !== envelope.clientId ||
    String(receipt['seq']) !== String(envelope.seq)
  )
    return 'the stored status, device or sequence differs from the answer';
  return refusalProblem(found, verdict);
}

function refusalProblem(found: Case, verdict: Verdict): Evidence {
  const refusals = receiptRows(found, REFUSALS);
  if (verdict.status === 'applied')
    return refusals.length === 0 ? null : 'an applied command has a refusal';
  const [refusal] = refusals;
  return refusals.length === 1 &&
    refusal?.['code'] === verdict.code &&
    refusal['message'] === verdict.message
    ? null
    : 'the stored refusal differs from the answer';
}

function issueWithNotice(
  rows: readonly Row[],
  clientId: string,
  verdict: Verdict
): Evidence {
  const [notice] = rows;
  if (rows.length !== 1 || !notice)
    return `found ${String(rows.length)} refusal notices`;
  if (notice['client_id'] !== clientId)
    return `notice for ${String(notice['client_id'])} instead of ${clientId}`;
  if (String(notice['acknowledged']) !== '0')
    return 'already marked as acknowledged';
  return notice['code'] === verdict.code &&
    notice['message'] === verdict.message
    ? null
    : 'the refusal notice gives a different reason';
}

function missingNotice({ moments, memory, stage, gone }: World): Breach {
  const refusals =
    memory.ending.refusals ?? rowsOf(stage.place.database, REFUSALS);
  const byCommand = Map.groupBy(
    [...refusals.values()].filter((row) => row['deleted_at'] === null),
    (row) => row['mutation_id']
  );
  for (const moment of moments) {
    if (moment.kind !== 'saves') continue;
    const problem = firstProblem(moment, ({ envelope, device, verdict }) =>
      verdict?.status === 'rejected' && !gone.has(device.person)
        ? issueWithNotice(
            byCommand.get(envelope.id) ?? [],
            envelope.clientId,
            verdict
          )
        : null
    );
    if (problem) return problem;
  }
  return null;
}

export const REFUSAL_NOTICES: CommandInvariant = {
  id: 'commands.refusals-reach-the-sender',
  domain: 'auth',
  timing: 'settled',
  needs: ['virtualTime'],
  contract:
    'After background work, each refused command still has one unacknowledged notice with the original reason on the device that sent it.',
  guarantee: 'safety',
  scope: 'refused commands from people whose accounts still exist',
  severity: 'high',
  evidence: 'the original verdict and the notice stored for the sending device',
  basis: 'platform/sync-engine/specs/note-refused-edits.feature',
  trust: 'proven',
  ...inTheEnd('a refusal notice was lost or misdirected', missingNotice),
};
