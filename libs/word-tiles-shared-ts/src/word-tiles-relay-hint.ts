import { cellName } from './word-tiles-board';
import { loadedLexicon } from './word-tiles-lexicon';
import { type GeneratedMove, generateMoves } from './word-tiles-moves';
import type { WordTilesPuzzle } from './word-tiles-puzzle';
import { playRelay, type Relay, replayRelay } from './word-tiles-relay';
import { TILES } from './word-tiles-tiles';

export function rackTileIds(rack: string): readonly number[] {
  const taken = new Set<number>();
  return [...rack].map((symbol) => {
    const tile = TILES.find((t) => t.symbol === symbol && !taken.has(t.id));
    if (tile === undefined) throw new Error(`no ${symbol} tile for the rack`);
    taken.add(tile.id);
    return tile.id;
  });
}

export function playAction(
  puzzle: WordTilesPuzzle,
  ids: readonly number[],
  move: GeneratedMove
): string {
  const size = Math.sqrt(puzzle.board.length);
  const tiles = move.tiles.map(
    (t) => `${cellName(t.cell, size)}=${ids.indexOf(t.tile)}${t.assigned ?? ''}`
  );
  return `play:${tiles.join('.')}`;
}

const RELAY_HINT_BUDGET = 200_000;
const RELAY_AHEAD_BUDGET = 50_000;

function rackPlays(
  puzzle: WordTilesPuzzle,
  relay: Relay,
  budget: number
): readonly string[] {
  const lexicon = loadedLexicon(puzzle.lexicon);
  const rack = relay.racks[relay.moves.length];
  if (lexicon === null || rack === undefined) return [];
  const ids = rackTileIds(rack);
  const search = generateMoves({
    board: relay.board,
    rack: ids,
    ruleset: puzzle.ruleset,
    trie: lexicon.trie,
    budget,
  });
  return [...search.moves]
    .sort((a, b) => b.score - a.score)
    .map((move) => playAction(puzzle, ids, move));
}

function reachesTarget(
  puzzle: WordTilesPuzzle,
  state: string,
  action: string
): boolean {
  const racks = 1 + (puzzle.nextRacks?.length ?? 0);
  let at = state;
  let play: string | undefined = action;
  for (let turn = 0; turn < racks; turn += 1) {
    if (play === undefined) return false;
    const next = playRelay(puzzle, at, play);
    const relay = next.accepted ? replayRelay(puzzle, next.state) : null;
    if (!next.accepted || relay === null || !relay.valid) return false;
    if (relay.value.finished) return relay.value.total >= puzzle.target;
    at = next.state;
    play = rackPlays(puzzle, relay.value, RELAY_AHEAD_BUDGET)[0];
  }
  return false;
}

const RELAY_HINT_LEADS = 8;

export function relayHint(
  puzzle: WordTilesPuzzle,
  state: string
): string | null {
  const relay = replayRelay(puzzle, state);
  if (!relay.valid || relay.value.finished) return null;
  const plays = rackPlays(puzzle, relay.value, RELAY_HINT_BUDGET);
  const lead = plays
    .slice(0, RELAY_HINT_LEADS)
    .find((action) => reachesTarget(puzzle, state, action));
  const lastRack = relay.value.moves.length === relay.value.racks.length - 1;
  return lead ?? (lastRack ? null : (plays[0] ?? null));
}
