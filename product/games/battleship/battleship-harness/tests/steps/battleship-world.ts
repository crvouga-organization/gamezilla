import { requireTwoPlayerSide } from '@platform/turn-game-shared/game-rules';
import {
  type BattleshipLineup,
  establishBattleship,
  showFleetSetup,
} from '@product/battleship-harness/battleship-actions';
import { isJsonRecord } from '@product/battleship-harness/battleship-json-records';
import {
  type BattleshipView,
  battleshipView,
} from '@product/battleship-harness/battleship-view';
import { SHIP_IDS } from '@product/battleship-shared/battleship-board';
import type { Orientation } from '@product/battleship-shared/battleship-fleet';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

export type BattleshipWorld = Pick<HarnessWorld, 's' | 'memo'>;

const SETTLE_MS = 10_000;
const BEFORE = 'battleship-before';
const GAME = 'battleship-game';
const PLAYERS = ['alice', 'bob'] as const;

export async function remember(w: BattleshipWorld): Promise<void> {
  const views: Record<string, BattleshipView> = {};
  for (const player of PLAYERS) views[player] = await sees(w, player);
  w.memo.set(BEFORE, views);
}

function isBattleshipView(value: unknown): value is BattleshipView {
  if (!isJsonRecord(value)) return false;
  const { screen, setup, own, target } = value;
  return (
    isJsonRecord(screen) &&
    isJsonRecord(setup) &&
    isJsonRecord(own) &&
    isJsonRecord(target)
  );
}

function isRememberedViews(
  value: unknown
): value is Partial<Record<string, BattleshipView>> {
  return (
    isJsonRecord(value) &&
    PLAYERS.every((player) => isBattleshipView(value[player]))
  );
}

export function remembered(w: BattleshipWorld, actor: string): BattleshipView {
  const views = w.memo.get(BEFORE);
  const view = isRememberedViews(views) ? views[actor] : undefined;
  if (view === undefined) throw new Error(`No earlier boards of ${actor}`);
  return view;
}

export async function setupBattleship(
  w: BattleshipWorld,
  lineup: BattleshipLineup = {}
): Promise<void> {
  await w.s.apply(establishBattleship, lineup);
  w.memo.set(GAME, true);
  await remember(w);
}

export async function setupPlacing(w: BattleshipWorld): Promise<void> {
  if (w.memo.get(GAME) === true) return;
  await setupBattleship(w, { active: true, chooseSetups: false });
}

export async function sees(w: BattleshipWorld, actor: string) {
  await w.s.apply(showFleetSetup, actor);
  return w.s.read(battleshipView, actor);
}

export async function seesOnce(
  w: BattleshipWorld,
  actor: string,
  pred: (view: BattleshipView) => boolean
) {
  await w.s.apply(showFleetSetup, actor);
  return w.s.until((s) => battleshipView(s, actor), {
    maxMs: SETTLE_MS,
    pred,
  });
}

export function cellNamed(text: string): string {
  return text.toLowerCase();
}

export function cellsNamed(text: string): readonly string[] {
  return text.split(/, | and | or /).map(cellNamed);
}

export function shipNamed(text: string) {
  const id = SHIP_IDS.find((ship) => ship === text);
  if (!id) throw new Error(`Unknown ship ${text}`);
  return id;
}

export function orientationNamed(text: string): Orientation {
  if (text === 'horizontally') return 'h';
  if (text === 'vertically') return 'v';
  throw new Error(`Unknown direction ${text}`);
}

export async function sideOf(w: BattleshipWorld, actor: string) {
  const side = (await sees(w, actor)).screen.mySide;
  if (side === null) throw new Error(`${actor} plays no side`);
  return requireTwoPlayerSide(side);
}
