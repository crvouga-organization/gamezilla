import { present } from '@pkgs/assert-root-shared-ts/present';
import { SHIPS } from './battleship-board';
import {
  encodeFleet,
  type PlacedShip,
  parseFleet,
  randomFleet,
} from './battleship-fleet';
import { consistentFleet } from './battleship-intel';
import {
  decodeBattleshipPosition,
  otherSide,
  readBattleshipPosition,
} from './battleship-position';
import { parseProposal } from './battleship-rounds';
import { battleshipRules, resolveBattleshipShot } from './battleship-rules';

export type PracticeSession = {
  readonly state: string;
  readonly fleets: {
    readonly setups: { readonly white: string; readonly black: string };
    readonly ownSetup: string;
  };
  readonly history: readonly string[];
  readonly hint: string | null;
  readonly solved: boolean;
  readonly syncKey: number;
};

export function seededPrng(seedValue: number): () => number {
  let state = Math.trunc(seedValue) >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b_79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function encodeFleetPlacements(ships: readonly PlacedShip[]): string {
  const byId = new Map(ships.map((ship) => [ship.ship, ship]));
  return encodeFleet(SHIPS.map((ship) => present(byId.get(ship.id), 'ship')));
}

export function practiceFleetPair(
  position: string,
  viewer: 'white' | 'black',
  random: () => number
): PracticeSession['fleets'] {
  const battle = readBattleshipPosition(position);
  const fallback = (): string => randomFleet(random);
  if (battle === null) {
    const white = fallback();
    const black = fallback();
    return {
      setups: { white, black },
      ownSetup: viewer === 'white' ? white : black,
    };
  }
  const rival = otherSide(viewer);
  const viewerAttack = consistentFleet(battle.shots[viewer], random);
  const rivalAttack = consistentFleet(battle.shots[rival], random);
  const viewerFleet =
    rivalAttack !== null && rivalAttack.length === SHIPS.length
      ? encodeFleetPlacements(rivalAttack)
      : fallback();
  const rivalFleet =
    viewerAttack !== null && viewerAttack.length === SHIPS.length
      ? encodeFleetPlacements(viewerAttack)
      : fallback();
  return {
    setups:
      viewer === 'white'
        ? { white: viewerFleet, black: rivalFleet }
        : { white: rivalFleet, black: viewerFleet },
    ownSetup: parseFleet(viewerFleet) !== null ? viewerFleet : fallback(),
  };
}

export function normalizePracticeOrigin(position: string | undefined): string {
  if (position === undefined) return battleshipRules.initial();
  const battle = readBattleshipPosition(position);
  return battle !== null && battle.winner === null
    ? position
    : battleshipRules.initial();
}

export function playablePracticeLine(
  position: string,
  actions: readonly string[]
): boolean {
  const battle = readBattleshipPosition(position);
  return (
    battle !== null &&
    battle.winner === null &&
    actions.every((action) => parseProposal(action) !== null)
  );
}

export function initPracticeSession(
  origin: string,
  seed: number,
  syncKey = 0
): PracticeSession {
  const turn = decodeBattleshipPosition(origin).turn;
  return {
    state: origin,
    fleets: practiceFleetPair(origin, turn, seededPrng(seed)),
    history: [],
    hint: null,
    solved: false,
    syncKey,
  };
}

export function stepPracticeSession(args: {
  readonly session: PracticeSession;
  readonly before: string;
  readonly proposal: string;
  readonly goal?: string | undefined;
}): PracticeSession | null {
  if (args.before !== args.session.state) return null;
  const action = resolveBattleshipShot(
    args.before,
    args.proposal,
    args.session.fleets.setups
  );
  const played = action
    ? battleshipRules.play(args.before, action, '', [])
    : null;
  if (played === null) return null;
  const parsed = parseProposal(args.proposal);
  const hitGoal =
    args.goal !== undefined &&
    (args.proposal === args.goal || parsed?.cell === args.goal);
  return {
    ...args.session,
    state: played.position,
    history: [...args.session.history, args.before],
    hint: null,
    solved: args.session.solved || hitGoal,
    syncKey: args.session.syncKey + 1,
  };
}

export function undoPracticeSession(
  session: PracticeSession,
  viewer: 'white' | 'black'
): PracticeSession | null {
  for (let idx = session.history.length - 1; idx >= 0; idx -= 1) {
    const prior = session.history[idx];
    if (prior && decodeBattleshipPosition(prior).turn === viewer) {
      return {
        ...session,
        state: prior,
        history: session.history.slice(0, idx),
        hint: null,
        solved: false,
        syncKey: session.syncKey + 1,
      };
    }
  }
  return null;
}

export function restartPracticeSession(
  session: PracticeSession,
  origin: string
): PracticeSession {
  return {
    ...session,
    state: origin,
    history: [],
    hint: null,
    solved: false,
    syncKey: session.syncKey + 1,
  };
}
