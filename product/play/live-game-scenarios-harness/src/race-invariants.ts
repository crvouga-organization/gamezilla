import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import { RACE_VIEWERS } from '@product/game-session-harness/live-network-system';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import { RecoverSimulation } from '@product/game-session-shared/simulation-recovery';
import type { RaceRule } from './race-record';
import type { RaceWorld } from './race-world';
import { raceIn } from './race-world';

const STEP = {
  timing: 'step',
  needs: ['virtualTime'],
  trust: 'proven',
} as const;

function keepsRule(
  rule: RaceRule,
  claim: string
): Pick<SystemInvariant<RaceWorld>, 'check'> {
  return {
    check: ({ surface: { record } }) => {
      const evidence = record.brokenBy(rule);
      if (evidence !== null) throw new BrokenContract(claim, evidence);
    },
  };
}

const INPUTS: readonly SystemInvariant<RaceWorld>[] = [
  {
    ...STEP,
    id: 'live-games.only-chosen-inputs-count',
    contract:
      'A side moves only by what its own player chose. Nobody else can steer it, and nothing sent for an earlier part of the game counts.',
    domain: 'gameplay',
    guarantee: 'safety',
    scope: 'every input in every race a device was shown',
    severity: 'critical',
    evidence: 'the input nobody chose',
    basis: 'product/games/pong/specs/pong-shared-control.feature',
    ...keepsRule(
      'only-chosen-inputs',
      'an input counted that its player never chose'
    ),
  },
  {
    ...STEP,
    id: 'live-games.input-takes-effect-once',
    contract:
      'What a device sent for its player counts at most once, in the order it was sent, and never again after the room came back.',
    domain: 'gameplay',
    guarantee: 'transaction',
    scope: 'every input in every race a device was shown',
    severity: 'high',
    evidence: 'the input that counted without being sent once more',
    basis: 'product/play/specs/game-session-connection.feature',
    ...keepsRule('inputs-count-once', 'an input counted twice or out of turn'),
  },
];

async function checkConfirmed(world: RaceWorld): Promise<void> {
  const { record, kit } = world;
  const conflict = record.brokenBy('confirmed-is-kept');
  if (conflict !== null)
    throw new BrokenContract(
      'the race a device was shown is no longer part of the race',
      conflict
    );

  const game = raceIn(world);
  if (record.retained(game.execution?.tick ?? 0, game.fen)) return;
  const saved = await kit.storage.loadLiveState(kit.topic);
  const frame =
    saved !== null && RecoverSimulation.is(saved.payload)
      ? saved.payload.payload.checkpoint
      : null;
  if (
    frame?.gameId === game.id &&
    frame.execution.epoch === game.execution?.epoch &&
    record.retained(frame.execution.tick, frame.position)
  )
    return;
  throw new BrokenContract(
    'the last confirmed race is missing from storage',
    JSON.stringify({
      confirmed: record.furthest(),
      committed: game.fen,
      saved: frame?.position,
    })
  );
}

const HISTORY: readonly SystemInvariant<RaceWorld>[] = [
  {
    ...STEP,
    id: 'live-games.confirmed-race-is-kept',
    contract:
      'What the room has shown anybody stays part of the race: later moments continue it, for every viewer and after a restart of the room.',
    domain: 'persistence',
    guarantee: 'recovery',
    scope: 'every race the room sent to a device',
    severity: 'critical',
    evidence: 'the two moments that contradict each other',
    basis: 'product/play/specs/game-sessions.feature',
    check: ({ surface }) => checkConfirmed(surface),
  },
  {
    ...STEP,
    id: 'live-games.shown-race-never-runs-backwards',
    contract:
      'While a race runs on a screen, its progress never goes back, however late the news arrives.',
    domain: 'gameplay',
    guarantee: 'safety',
    scope: 'what each device shows between two pauses',
    severity: 'medium',
    evidence: 'the viewer and the two distances',
    basis:
      'product/play/game-session-harness/tests/live-network-regression.test.ts',
    ...keepsRule('never-backwards', 'the shown race ran backwards'),
  },
  {
    ...STEP,
    id: 'live-games.finished-stays-finished',
    contract:
      'A finished race keeps its result and its last position. No returning device and no restart revives it.',
    domain: 'gameplay',
    guarantee: 'safety',
    scope: 'the race in the room after it ended',
    severity: 'critical',
    evidence: 'the first result and the later one',
    basis: 'product/play/specs/game-session-connection.feature',
    ...keepsRule('finished-stays', 'a finished race changed'),
  },
  {
    ...STEP,
    id: 'live-games.result-is-earned',
    contract:
      'A race ends at the finish line, or after somebody was away for 30 seconds: one player away loses it, both away call it off.',
    domain: 'gameplay',
    guarantee: 'safety',
    scope: 'the moment the race ends in the room',
    severity: 'high',
    evidence: 'the result and what was missing for it',
    basis:
      'product/play/live-game-scenarios-harness/tests/race-results.test.ts',
    check: ({ surface: { record } }) => {
      const claim = record.brokenBy('result-is-earned');
      if (claim !== null) throw new BrokenContract(claim, '');
    },
  },
];

const TRAFFIC: readonly SystemInvariant<RaceWorld>[] = [
  {
    ...STEP,
    id: 'live-games.each-moment-is-sent-once',
    contract: 'The room sends every moment of a race once.',
    domain: 'multiplayer',
    guarantee: 'safety',
    scope: 'every moment the room hands to its connections',
    severity: 'medium',
    evidence: 'the part of the game and the number of the moment',
    basis:
      'product/play/game-session-harness/tests/concurrent-live-rooms.test.ts',
    ...keepsRule('moments-sent-once', 'the room sent one moment twice'),
  },
  {
    ...STEP,
    id: 'live-games.one-answer-per-question',
    contract:
      'A device gets a moment of its own only after asking for it, once for each question.',
    domain: 'multiplayer',
    guarantee: 'safety',
    scope: 'every moment the room sends to one device alone',
    severity: 'medium',
    evidence: 'the device and the moment it did not ask for',
    basis:
      'product/play/game-session-harness/tests/concurrent-live-rooms.test.ts',
    ...keepsRule(
      'one-answer-each',
      'a device got an answer without a question'
    ),
  },
];

function viewersBehind(world: RaceWorld): string {
  const race = raceIn(world);
  return RACE_VIEWERS.flatMap((viewer) => {
    const state = world.kit.clients.get(viewer)?.snapshot();
    const known =
      state === undefined ? null : GameSessionsAttr.from(state).current;
    if (known?.fen !== race.fen || known.outcome !== race.outcome)
      return [`${viewer} holds another race`];
    if (race.status !== 'active') return [];
    if (world.race.stale.get(viewer) !== false)
      return [`${viewer} waits for the race`];
    return world.race.positions.get(viewer) === race.fen
      ? []
      : [`${viewer} shows another race`];
  }).join('; ');
}

const ROOM: readonly SystemInvariant<RaceWorld>[] = [
  {
    ...STEP,
    id: 'live-games.room-keeps-its-log',
    property: 'invariants',
    contract:
      'The room of a live game is its event log: numbered without gaps, one outcome per command, and every unsent command also in durable storage.',
    domain: 'persistence',
    guarantee: 'transaction',
    scope: 'the log, the command outcomes and the durable queues',
    severity: 'critical',
    evidence: 'the broken law and the values that differ',
    basis: 'platform/room/room-harness/src/tiger-invariants.ts',
  },
  {
    id: 'live-games.viewers-agree-after-recovery',
    timing: 'settled',
    needs: ['virtualTime', 'partition'],
    trust: 'proven',
    contract:
      'Once every fault is lifted, both players and everybody watching see the race the room holds.',
    domain: 'recovery',
    guarantee: 'recovery',
    scope: 'every device and the room',
    severity: 'high',
    evidence: 'the viewers that differ and how',
    basis: 'product/games/pong/specs/pong-shared-control.feature',
    check: async ({ run }) => {
      await run.until(viewersBehind, { pred: (behind) => behind === '' });
    },
  },
];

export const RACE_INVARIANTS: readonly SystemInvariant<RaceWorld>[] = [
  ...INPUTS,
  ...HISTORY,
  ...TRAFFIC,
  ...ROOM,
];
