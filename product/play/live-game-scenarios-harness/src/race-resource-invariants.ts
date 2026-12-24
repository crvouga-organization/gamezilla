import { simulationAwaitsAbsence } from '@product/game-session-shared/simulation-absence';
import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type { RaceWorld } from './race-world';
import { raceIn } from './race-world';

const LIFECYCLE =
  'product/games/light-cycles/light-cycles-harness/tests/light-cycles-lifecycle.test.ts';

const RESOURCE = {
  needs: ['virtualTime'],
  trust: 'proven',
  domain: 'resources',
  guarantee: 'resource',
  severity: 'medium',
  basis: LIFECYCLE,
} as const;

function runningMoreThan({ loops }: RaceWorld, limit: number): string {
  return loops
    .devices()
    .filter((owner) => loops.running(owner) > limit)
    .map((owner) => `${owner}: ${String(loops.running(owner))}`)
    .join(', ');
}

function checkRest(world: RaceWorld): void {
  const { loops, kit } = world;
  const { status, execution } = raceIn(world);
  const awaited = loops.awaited();
  const ticking = loops.running('room');
  if (ticking > 0 && (status !== 'active' || awaited.length > 0))
    throw new BrokenContract(
      'the room of a live game ticks while nobody can play',
      `${String(ticking)} timers; ${status}; away: ${awaited.join(', ')}`
    );
  const waits = status === 'active' && simulationAwaitsAbsence(execution);
  const alarms = loops.running('alarm');
  if (alarms > 0 && !waits && !kit.isServerCrashed())
    throw new BrokenContract(
      'the room of a live game keeps an alarm for nobody',
      `${String(alarms)} alarms; ${status}`
    );
}

export const RACE_RESOURCE_INVARIANTS: readonly SystemInvariant<RaceWorld>[] = [
  {
    ...RESOURCE,
    id: 'live-games.room-rests-without-play',
    timing: 'step',
    contract:
      'When a live game has ended or a player is away, nothing ticks in its room. The only alarm it may keep is the one that ends the wait for a missing player.',
    scope: 'the timers and the alarm of the room',
    evidence: 'what still runs, the status of the game and who is away',
    check: ({ surface }) => checkRest(surface),
  },
  {
    ...RESOURCE,
    id: 'live-games.one-loop-each',
    timing: 'step',
    contract:
      'The room and every device run a live game in one loop each, however often a player drops and returns.',
    scope: 'the timers and screen updates of the room and every device',
    evidence: 'who runs more than one loop and how many',
    check: ({ surface }) => {
      const doubled = runningMoreThan(surface, 1);
      if (doubled !== '')
        throw new BrokenContract('a live game runs in two loops', doubled);
    },
  },
  {
    ...RESOURCE,
    id: 'live-games.nothing-ticks-after-closing',
    timing: 'closed',
    contract:
      'Once the room and the devices have closed a live game, none of its timers, screen updates or alarms are left.',
    scope: 'everything the room and every device started for the game',
    evidence: 'who still runs something and how much',
    check: ({ surface }) => {
      const left = runningMoreThan(surface, 0);
      if (left !== '')
        throw new BrokenContract('a closed live game still ticks', left);
    },
  },
];
