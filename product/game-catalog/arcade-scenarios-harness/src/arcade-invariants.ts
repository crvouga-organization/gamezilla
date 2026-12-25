import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type { ArcadeDevice, ArcadeMatch, TickRule } from './arcade-match';
import { decoded } from './arcade-match';

type Claim = Pick<
  SystemInvariant<ArcadeMatch>,
  | 'id'
  | 'contract'
  | 'basis'
  | 'evidence'
  | 'severity'
  | 'guarantee'
  | 'timing'
  | 'domain'
  | 'trust'
> & { readonly check?: (match: ArcadeMatch) => void };

function reported(match: ArcadeMatch, id: string, contract: string): void {
  const problem = match.problems.find(({ invariant }) => invariant === id);
  if (problem !== undefined)
    throw new BrokenContract(problem.claim ?? contract, problem.evidence);
}

function arcadeInvariant({
  check,
  ...claim
}: Claim): SystemInvariant<ArcadeMatch> {
  return {
    ...claim,
    scope: 'one match: its server, a resumed server and every player’s device',
    needs: [],
    check: ({ surface }) => {
      reported(surface, claim.id, claim.contract);
      check?.(surface);
    },
  };
}

export type ArcadeLaw = {
  readonly invariant: SystemInvariant<ArcadeMatch>;
  readonly rule: TickRule;
};

export function arcadeLaw(
  claim: Pick<Claim, 'id' | 'contract' | 'basis' | 'evidence' | 'trust'>,
  holds: TickRule['holds']
): ArcadeLaw {
  return {
    invariant: arcadeInvariant({
      ...claim,
      timing: 'step',
      domain: 'gameplay',
      guarantee: 'safety',
      severity: 'critical',
    }),
    rule: { id: claim.id, holds },
  };
}

function firstUnheard(device: ArcadeDevice): number {
  return Math.min(
    Number.POSITIVE_INFINITY,
    ...device.waiting.map(({ input }) => input.tick)
  );
}

function deviceAgrees(match: ArcadeMatch, device: ArcadeDevice): void {
  const { simulation, authority, kept } = match;
  const { timeline } = device;
  const last = Math.min(
    authority.committedTick(),
    timeline.presentTick(),
    firstUnheard(device) - 1
  );
  const first = timeline.confirmedTick();
  for (const tick of new Set([first, Math.floor((first + last) / 2), last])) {
    const expected = kept.get(tick);
    if (tick < first || tick > last || expected === undefined) continue;
    const shown = simulation.codec.encode(timeline.heldAt(tick));
    if (shown !== expected)
      throw new BrokenContract(
        'a device that heard every input shows another moment than the server',
        `${device.side} at tick ${String(tick)} shows ${shown}, the server had ${expected}`
      );
  }
}

function storedAndBack(match: ArcadeMatch): void {
  const { simulation, authority } = match;
  const text = simulation.codec.encode(authority.current());
  decoded(simulation, match.start);
  const back = simulation.codec.encode(decoded(simulation, text));
  if (back !== text)
    throw new BrokenContract(
      'a stored moment reads back as another moment',
      `${text} became ${back}`
    );
}

const STEP = {
  timing: 'step',
  domain: 'gameplay',
  trust: 'provisional',
} as const;

export const ARCADE_INVARIANTS: readonly SystemInvariant<ArcadeMatch>[] = [
  arcadeInvariant({
    ...STEP,
    id: 'arcade.every-moment-can-be-stored',
    contract:
      'Every moment of a match is a valid position that can be stored and read back unchanged.',
    guarantee: 'safety',
    severity: 'critical',
    evidence: 'the moment that is refused or changed',
    basis:
      'platform/turn-game/turn-game-shared/src/game-simulation.ts: a simulation stores its state through its codec',
    check: (match) => {
      if (match.problems.length === 0) storedAndBack(match);
    },
  }),
  arcadeInvariant({
    ...STEP,
    id: 'arcade.same-inputs-give-the-same-game',
    contract:
      'A server that resumed from storage and received the same accepted inputs is in the same state at every tick, whatever was refused.',
    guarantee: 'safety',
    severity: 'critical',
    evidence: 'the first tick that differs and both states',
    basis:
      'platform/turn-game/turn-game-shared/src/simulation.ts: a step is a function of the state, the inputs and the tick',
  }),
  arcadeInvariant({
    ...STEP,
    domain: 'multiplayer',
    id: 'arcade.rollback-equals-straight-play',
    contract:
      'A device that heard inputs late and re-simulated them shows exactly the moments the server had.',
    guarantee: 'safety',
    severity: 'critical',
    evidence: 'the device, the tick and both states',
    basis: 'product/play/game-simulation-shared/src/rollback-timeline.ts',
    check: (match) => {
      if (match.problems.length === 0)
        for (const device of match.devices) deviceAgrees(match, device);
    },
  }),
  arcadeInvariant({
    ...STEP,
    id: 'arcade.finished-matches-stay-finished',
    contract:
      'Once a match has a result, neither time nor input changes the result.',
    guarantee: 'safety',
    severity: 'critical',
    evidence: 'the first result and the later one',
    trust: 'proven',
    basis: 'product/play/specs/matched-game-over.feature',
    check: ({ outcome, simulation, authority }) => {
      if (outcome === null) return;
      const now = JSON.stringify(simulation.result(authority.current()));
      if (now !== outcome.text)
        throw new BrokenContract(
          'the result of a finished match changed',
          `${outcome.text} became ${now}`
        );
    },
  }),
  arcadeInvariant({
    ...STEP,
    id: 'arcade.impossible-inputs-are-refused',
    contract:
      'An input for the past or the far future, with a used number or without a known meaning is refused.',
    guarantee: 'safety',
    severity: 'high',
    evidence: 'the input that was accepted',
    basis: 'platform/turn-game/turn-game-shared/src/simulation.ts',
  }),
  arcadeInvariant({
    ...STEP,
    id: 'arcade.bots-steer-like-players',
    contract: 'Every input a bot gives is one a person could give.',
    guarantee: 'safety',
    severity: 'high',
    evidence: 'the input the game does not know',
    basis: 'platform/turn-game/turn-game-shared/src/game-simulation.ts',
  }),
];
