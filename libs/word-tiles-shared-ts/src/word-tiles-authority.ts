import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  formatAction,
  type PlacedLetter,
  type Proposal,
  type PublicAction,
  parseAction,
  parseProposal,
} from './word-tiles-action';
import {
  decodeHidden,
  drawInto,
  encodeHidden,
  exchangeTiles,
  type HiddenState,
  recordRack,
  takeFromRack,
} from './word-tiles-hidden';
import type { Lexicon } from './word-tiles-lexicon';
import { evaluatePlacement, unknownWords } from './word-tiles-placement';
import { playAction } from './word-tiles-play';
import { decodePosition, type WordTilesPosition } from './word-tiles-position';
import { RULESET } from './word-tiles-ruleset';
import { challengeMode } from './word-tiles-settings';
import { BLANK, rackValue, tileOf, tileSymbol } from './word-tiles-tiles';

export type Resolution =
  | { readonly ok: true; readonly action: string; readonly hidden: string }
  | { readonly ok: false; readonly refusal: string };

function refuse(refusal: string): Resolution {
  return { ok: false, refusal };
}

function rackValues(hidden: HiddenState): readonly number[] {
  return hidden.racks.map(rackValue);
}

function owns(hidden: HiddenState, seat: number, tiles: readonly number[]) {
  const rack = new Set(hidden.racks[seat]);
  return tiles.every((tile) => rack.has(tile));
}

function placedLetters(proposal: Extract<Proposal, { kind: 'place' }>) {
  return proposal.tiles.map(
    (t): PlacedLetter => ({
      cell: t.cell,
      letter: t.assigned ?? present(tileOf(t.tile), 'tileOf(t.tile)').symbol,
      blank: t.assigned !== null,
    })
  );
}

function decided(
  position: WordTilesPosition,
  action: PublicAction,
  hidden: HiddenState
): Resolution {
  for (const end of [null, rackValues(hidden)]) {
    const recorded: PublicAction = { ...action, end };
    if (playAction(position, recorded) !== null)
      return {
        ok: true,
        action: formatAction(recorded, position.ruleset),
        hidden: encodeHidden(hidden),
      };
  }
  throw new Error('the authority recorded an action its rules refuse');
}

function boardMatches(board: string, tiles: readonly number[]): boolean {
  const visible = board.replaceAll('.', '').replace(/[a-z]/g, BLANK);
  return (
    visible.length === tiles.length &&
    Array.from(visible).sort().join('') ===
      tiles.map(tileSymbol).sort().join('')
  );
}

function agrees(position: WordTilesPosition, hidden: HiddenState): boolean {
  return (
    hidden.bag.length === position.bag &&
    hidden.racks.every((rack, seat) => rack.length === position.racks[seat]) &&
    boardMatches(position.board, hidden.board)
  );
}

function resolvePlacement(
  position: WordTilesPosition,
  proposal: Extract<Proposal, { kind: 'place' }>,
  hidden: HiddenState,
  lexicon: Lexicon
): Resolution {
  const seat = position.turn;
  const tiles = proposal.tiles.map((t) => t.tile);
  if (!owns(hidden, seat, tiles)) return refuse('not your tiles');
  const placed = placedLetters(proposal);
  const evaluation = evaluatePlacement(
    position.board,
    placed,
    position.ruleset
  );
  if (!evaluation.ok) return refuse(evaluation.refusal);
  if (challengeMode(position.ruleset) !== 'strict')
    return decided(position, { kind: 'place', placed, end: null }, hidden);
  const unknown = unknownWords(evaluation.score, lexicon.has);
  if (unknown.length > 0)
    return refuse(`not in the word list: ${unknown.join(', ')}`);
  const next = drawAfterPlay(hidden, seat, tiles);
  return decided(
    position,
    {
      kind: 'place',
      placed: [...placed].sort((a, b) => a.cell - b.cell),
      end: null,
    },
    next
  );
}

function resolveExchange(
  position: WordTilesPosition,
  proposal: Extract<Proposal, { kind: 'exchange' }>,
  hidden: HiddenState
): Resolution {
  const seat = position.turn;
  if (hidden.bag.length < RULESET.exchangeMinimumBag)
    return refuse('too few tiles in the bag to exchange');
  if (proposal.tiles.length === 0 || !owns(hidden, seat, proposal.tiles))
    return refuse('not your tiles');
  return decided(
    position,
    { kind: 'exchange', count: proposal.tiles.length, end: null },
    exchangeTiles(hidden, seat, proposal.tiles)
  );
}

function resolveMove(
  position: WordTilesPosition,
  proposal: Proposal,
  hidden: HiddenState,
  lexicon: Lexicon
): Resolution {
  if (proposal.kind === 'pass')
    return decided(position, { kind: 'pass', end: null }, hidden);
  if (proposal.kind === 'exchange')
    return resolveExchange(position, proposal, hidden);
  return resolvePlacement(position, proposal, hidden, lexicon);
}

export function resolveProposal(
  positionText: string,
  proposalText: string,
  hiddenText: string,
  lexicon: Lexicon
): Resolution {
  const position = decodePosition(positionText);
  if (position === null) throw new Error('unreadable position');
  if (lexicon.identity.key !== position.lexicon)
    throw new Error('the lexicon is not the one the game pins');
  const hidden = decodeHidden(hiddenText, position.seats);
  if (hidden === null || !agrees(position, hidden))
    throw new Error('unreadable hidden state');
  if (position.ended !== null) return refuse('the game is over');
  if (position.pending) return respond(position, proposalText, hidden, lexicon);
  const proposal = parseProposal(
    proposalText,
    Math.sqrt(position.board.length)
  );
  if (proposal === null) return refuse('not a move');
  return resolveMove(
    position,
    proposal,
    recordRack(hidden, position.turn),
    lexicon
  );
}

function drawAfterPlay(
  hidden: HiddenState,
  seat: number,
  tiles: readonly number[]
) {
  const placedHidden = takeFromRack(hidden, seat, tiles);
  return drawInto(
    { ...placedHidden, board: [...placedHidden.board, ...tiles] },
    seat,
    tiles.length
  );
}

function offeredTiles(
  rack: readonly number[],
  placed: readonly PlacedLetter[]
): number[] | null {
  const pool = [...rack];
  const ids: number[] = [];
  for (const tile of placed) {
    const index = pool.findIndex(
      (id) => tileOf(id)?.symbol === (tile.blank ? '?' : tile.letter)
    );
    if (index < 0) return null;
    ids.push(...pool.splice(index, 1));
  }
  return ids;
}

export function pendingInvalid(
  position: WordTilesPosition,
  lexicon: Lexicon
): boolean {
  const offer = parseAction(position.pending ?? '');
  if (offer?.kind !== 'place') return false;
  const result = evaluatePlacement(
    position.board,
    offer.placed,
    position.ruleset
  );
  return !result.ok || unknownWords(result.score, lexicon.has).length > 0;
}

function respond(
  position: WordTilesPosition,
  text: string,
  hidden: HiddenState,
  lexicon: Lexicon
): Resolution {
  if (text !== 'accept' && text !== 'challenge')
    return refuse('accept or challenge the word');
  const offer = parseAction(position.pending ?? '');
  if (offer?.kind !== 'place') return refuse('missing placement');
  assert.positiveInteger(
    position.seats,
    'word tiles position must have a positive seat count'
  );
  const seat = (position.turn + position.seats - 1) % position.seats;
  const tiles = offeredTiles(hidden.racks[seat] ?? [], offer.placed);
  if (!tiles) return refuse('not your tiles');
  const decision =
    text === 'accept'
      ? 'accept'
      : pendingInvalid(position, lexicon)
        ? 'upheld'
        : 'overruled';
  return decided(
    position,
    { kind: 'decision', decision, end: null },
    decision === 'upheld' ? hidden : drawAfterPlay(hidden, seat, tiles)
  );
}
