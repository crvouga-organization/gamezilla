import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type { Evidence } from '@product/command-scenarios-harness/cases';
import { reportTo } from '@product/command-scenarios-harness/cases';
import { questionNamed } from './questions';
import type { AskingWorld, Sighting } from './readers';
import type { Reply } from './replies';
import { isUpToDate } from './replies';
import type { Untold } from './told';

type QuestionRule = SystemInvariant<AskingWorld>;

const STEP = {
  timing: 'step',
  domain: 'persistence',
  needs: ['virtualTime'],
} as const;

const ANSWERS: ReadonlySet<string> = new Set([
  'ok',
  'not_modified',
  'denied',
  'retry_later',
]);
const AROUND_THE_DIFFERENCE = 120;

function eachSighting(
  claim: string,
  problemWith: (sighting: Sighting) => Evidence
): Required<Pick<QuestionRule, 'check'>> {
  const judged = new WeakMap<AskingWorld, number>();
  return {
    check: ({ surface: world }) => {
      const { sightings } = world.asking;
      const from = judged.get(world) ?? 0;
      judged.set(world, sightings.length);
      for (const sighting of sightings.slice(from)) {
        const problem = problemWith(sighting);
        const { asked, device, occasion } = sighting;
        if (problem !== null)
          reportTo(claim, {
            place: asked.question,
            text: `${device.name} ${occasion} ${asked.question} ${JSON.stringify(asked.params)}: ${problem}`,
          });
      }
    },
  };
}

function firstDifference(one: string, other: string): number {
  const at = [...one].findIndex((letter, index) => letter !== other[index]);
  return Math.max(0, (at < 0 ? one.length : at) - AROUND_THE_DIFFERENCE);
}

function difference(reply: Reply | null, current: Reply): string {
  const shown = reply?.content ?? null;
  if (shown === null || current.content === null)
    return `the answer is ${String(shown)?.slice(0, AROUND_THE_DIFFERENCE)} and not ${current.status} ${String(current.content).slice(0, AROUND_THE_DIFFERENCE)}`;
  const from = firstDifference(shown, current.content);
  const part = (text: string): string =>
    text.slice(from, from + 2 * AROUND_THE_DIFFERENCE);
  return `the app shows …${part(shown)}… and not …${part(current.content)}…`;
}

const isAnswer = ({ status }: Reply): boolean =>
  status === 'ok' || status === 'not_modified';

const SIGNED_OUT = 'HTTP 401';
const REFUSALS: ReadonlySet<string> = new Set(['denied', SIGNED_OUT]);

function answeredAfterLeaving({ reply, hasLeft }: Sighting): Evidence {
  return !hasLeft || reply.status === SIGNED_OUT
    ? null
    : `the server says ${reply.status} to somebody who deleted the account`;
}

function withoutAnswer(sighting: Sighting): Evidence {
  const { reply, isStruck, hasLeft, failures } = sighting;
  if (isStruck || hasLeft) return null;
  if (!ANSWERS.has(reply.status)) return `the server says ${reply.status}`;
  return failures.length > 0 ? failures.join('; ') : null;
}

function isShown({ asked, reply, shown, current }: Sighting): boolean {
  return reply.status === 'ok'
    ? shown?.content === current.content && current.status === 'ok'
    : isUpToDate(asked, shown, current);
}

function outdated(sighting: Sighting): Evidence {
  const { reply, shown, current, isStruck } = sighting;
  if (isAnswer(reply))
    return isShown(sighting) ? null : difference(shown, current);
  const isLeftOpen = isStruck && !REFUSALS.has(reply.status);
  if (reply.status !== current.status)
    return isLeftOpen
      ? null
      : `the server says ${reply.status} and not ${current.status}`;
  return isStruck || reply.content === current.content
    ? null
    : `the server gives the reason ${String(reply.content)} and not ${String(current.content)}`;
}

const changedByAsking = ({ effects }: Sighting): Evidence =>
  effects.length === 0
    ? null
    : `asking changed ${effects.map(({ table }) => table).join(', ')}`;

const lookedAtUnnamed = ({ unnamed }: Sighting): Evidence =>
  unnamed.length === 0 ? null : `it also reads ${unnamed.join(', ')}`;

function nobodyWasTold(
  { stage }: AskingWorld,
  { asked, device, seen, before, after, missing }: Untold
) {
  const news = stage.place.hub.announced
    .slice(seen.announcements)
    .map(({ topic, tables }) => `${topic}: ${tables.join(' ')}`);
  const { question, params } = asked;
  return {
    place: question,
    text: `${device.name} has ${question} ${JSON.stringify(params)} open, which looks at ${questionNamed(question).looksAt.join(' ')}. ${difference(before, after)} What was announced: ${news.join('; ') || 'nothing'}. What nothing brought: ${missing.join('; ') || 'no row'}`,
  };
}

export const QUESTION_RULES: readonly QuestionRule[] = [
  {
    ...STEP,
    id: 'questions.are-answered',
    contract:
      'The server answers every question that an app can ask, and turns away what may not be asked.',
    guarantee: 'safety',
    scope: 'every question, asked by everybody with any arguments',
    severity: 'high',
    evidence: 'the question, who asked it and what the server said',
    basis: 'platform/sync-engine/specs/notes-across-devices.feature',
    trust: 'proven',
    ...eachSighting('a question is not answered', withoutAnswer),
  },
  {
    ...STEP,
    id: 'questions.end-with-the-account',
    domain: 'auth',
    contract:
      'From the moment an account is deleted, every device of this person is signed out and hears nothing more from it.',
    guarantee: 'safety',
    scope: 'every question from any device of somebody who deleted the account',
    severity: 'critical',
    evidence: 'the question, the device and what the server said',
    basis: 'product/profile/specs/personal-data-retention.feature',
    trust: 'proven',
    ...eachSighting(
      'a deleted account still gets answers',
      answeredAfterLeaving
    ),
  },
  {
    ...STEP,
    id: 'questions.answers-are-current',
    contract:
      'Whatever the server remembers, an app that asks shows afterwards exactly what a freshly started server would answer, also at the door of a room and on the live channel. A question that meets trouble may stay open, but it is never refused because of it.',
    guarantee: 'safety',
    scope:
      'every question, also asked again with the proof of an earlier answer, and also while the database gives up on a statement, and every other address where an app reads something',
    severity: 'critical',
    evidence: 'what the app shows and what a fresh server answers',
    basis: 'platform/sync-engine/specs/notes-across-devices.feature',
    trust: 'proven',
    ...eachSighting('an answer is out of date', outdated),
  },
  {
    ...STEP,
    id: 'questions.doors-keep-their-word',
    domain: 'spaces',
    contract:
      'A running space admits its participants. A block in either direction between the host and a visitor bars entry even with a saved seat. An ended space admits nobody. A ticket opens a room once. The live channel carries the news about oneself and the spaces one takes part in, and nothing about others.',
    guarantee: 'safety',
    scope:
      'the rooms of spaces and matches and the live channel, for everybody',
    severity: 'critical',
    evidence: 'what the door said and who takes part in which space',
    basis: 'product/spaces/specs/space-lifecycle.feature',
    trust: 'proven',
    ...eachSighting('a door does not keep its word', ({ wrong }) => wrong),
  },
  {
    ...STEP,
    id: 'questions.asking-changes-nothing',
    contract: 'Asking a question changes nothing that anybody can see.',
    guarantee: 'safety',
    scope: 'every question',
    severity: 'high',
    evidence: 'the rows before and after the question',
    basis: 'platform/sync-engine/specs/notes-across-devices.feature',
    trust: 'proven',
    ...eachSighting('a question changes something', changedByAsking),
  },
  {
    ...STEP,
    id: 'questions.name-what-they-read',
    contract:
      'Reading a question once without any data names every table that its answer can depend on, because an app uses these names to know which messages concern the question.',
    guarantee: 'safety',
    scope: 'every question that returns stored rows',
    severity: 'high',
    evidence: 'the tables that were read and not named',
    basis: 'platform/sync-engine/specs/notes-across-devices.feature',
    trust: 'proven',
    ...eachSighting('a question reads more than it names', lookedAtUnnamed),
  },
  {
    ...STEP,
    id: 'questions.changes-are-announced',
    timing: 'settled',
    contract:
      'Whenever something that somebody did changes what an open question shows, the app that shows it gets a message that brings the whole change or makes it ask again.',
    guarantee: 'eventual',
    scope:
      'every open question that is told of all changes, so that its app rarely asks again, on every device, without the names of strangers, which are read again when their page opens',
    severity: 'high',
    evidence: 'what the app shows, what is true and what was announced',
    basis: 'platform/sync-engine/specs/notes-across-devices.feature',
    trust: 'proven',
    check: ({ surface: world }) => {
      const [surprise] = world.asking.untold;
      if (surprise !== undefined)
        reportTo(
          'a change is not announced to somebody who sees it',
          nobodyWasTold(world, surprise)
        );
    },
  },
];
