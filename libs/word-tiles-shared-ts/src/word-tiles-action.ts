import { present } from '@pkgs/assert-root-shared-ts/present';
import { cellName, layoutValid, parseCell, sizeFor } from './word-tiles-board';
import { RULESET } from './word-tiles-ruleset';
import { isBlankTile, isLetter, tileOf } from './word-tiles-tiles';

export type ProposedTile = {
  readonly cell: number;
  readonly tile: number;
  readonly assigned: string | null;
};

export type Proposal =
  | { readonly kind: 'pass' }
  | { readonly kind: 'exchange'; readonly tiles: readonly number[] }
  | { readonly kind: 'place'; readonly tiles: readonly ProposedTile[] };

export type PlacedLetter = {
  readonly cell: number;
  readonly letter: string;
  readonly blank: boolean;
};

export type Decision = 'accept' | 'upheld' | 'overruled';
export type PublicAction = (
  | { readonly kind: 'decision'; readonly decision: Decision }
  | { readonly kind: 'pass' }
  | { readonly kind: 'exchange'; readonly count: number }
  | { readonly kind: 'place'; readonly placed: readonly PlacedLetter[] }
) & {
  readonly end: readonly number[] | null;
};

const TILE_ID = /^(0|[1-9]\d?)$/;

function parseTileId(text: string): number | null {
  if (!TILE_ID.test(text)) return null;
  const id = Number(text);
  return tileOf(id) === null ? null : id;
}

function parseProposedTile(text: string, size: number): ProposedTile | null {
  const match = /^([a-u](?:[1-9]|1[0-9]|2[01]))=(\d{1,2})([A-Z]?)$/.exec(text);
  if (match === null) return null;
  const cell = parseCell(present(match[1], 'match[1]'), size);
  const tile = parseTileId(present(match[2], 'match[2]'));
  if (cell === null || tile === null) return null;
  const assigned = match[3] === '' ? null : present(match[3], 'match[3]');
  if (isBlankTile(tile) !== (assigned !== null)) return null;
  return { cell, tile, assigned };
}

function distinct(values: readonly number[]): boolean {
  return new Set(values).size === values.length;
}

function allPresent<T>(values: readonly (T | null)[]): T[] | null {
  const out: T[] = [];
  for (const value of values) {
    if (value === null) return null;
    out.push(value);
  }
  return out;
}

function parseSwap(list: string): Proposal | null {
  const tiles = allPresent(list.split('.').map(parseTileId));
  if (tiles === null || tiles.length > RULESET.rackSize) return null;
  return distinct(tiles) ? { kind: 'exchange', tiles } : null;
}

function parsePlay(list: string, size: number): Proposal | null {
  const tiles = allPresent(
    list.split('.').map((t) => parseProposedTile(t, size))
  );
  if (tiles === null || tiles.length > RULESET.rackSize) return null;
  if (!distinct(tiles.map((t) => t.cell))) return null;
  if (!distinct(tiles.map((t) => t.tile))) return null;
  return { kind: 'place', tiles };
}

export function parseProposal(text: string, size = 15): Proposal | null {
  if (text === 'pass') return { kind: 'pass' };
  if (text.startsWith('swap:')) return parseSwap(text.slice(5));
  if (text.startsWith('play:')) return parsePlay(text.slice(5), size);
  return null;
}

export function formatProposal(proposal: Proposal, size = 15): string {
  if (proposal.kind === 'pass') return 'pass';
  if (proposal.kind === 'exchange') return `swap:${proposal.tiles.join('.')}`;
  return `play:${[...proposal.tiles]
    .sort((a, b) => a.cell - b.cell)
    .map((t) => `${cellName(t.cell, size)}=${t.tile}${t.assigned ?? ''}`)
    .join('.')}`;
}

function parsePlaced(text: string, size: number): PlacedLetter | null {
  const match = /^([a-u](?:[1-9]|1[0-9]|2[01]))([A-Za-z])$/.exec(text);
  if (match === null) return null;
  const cell = parseCell(present(match[1], 'match[1]'), size);
  if (cell === null) return null;
  const raw = present(match[2], 'match[2]');
  const letter = raw.toUpperCase();
  return isLetter(letter) ? { cell, letter, blank: raw !== letter } : null;
}

function parseEnd(text: string | undefined): readonly number[] | null | false {
  if (text === undefined) return null;
  if (!text.startsWith('end:')) return false;
  const values = text.slice(4).split(',');
  if (!values.every((v) => /^\d{1,3}$/.test(v))) return false;
  return values.map(Number);
}

function parseBody(body: string, size: number): PublicAction | null {
  if (body === 'accept' || body === 'upheld' || body === 'overruled')
    return { kind: 'decision', decision: body, end: null };
  if (body === 'pass') return { kind: 'pass', end: null };
  if (/^swap:[1-7]$/.test(body))
    return { kind: 'exchange', count: Number(body.slice(5)), end: null };
  return parsePlacementBody(body, size);
}
function parsePlacementBody(body: string, size: number): PublicAction | null {
  if (!body.startsWith('play:')) return null;
  const letters = allPresent(
    body
      .slice(5)
      .split('.')
      .map((t) => parsePlaced(t, size))
  );
  if (letters === null || letters.length > RULESET.rackSize) return null;
  if (!distinct(letters.map((p) => p.cell))) return null;
  if (
    letters.some(
      (p, i) => i > 0 && p.cell < present(letters[i - 1], 'letters[i - 1]').cell
    )
  )
    return null;
  return { kind: 'place', placed: letters, end: null };
}

export function actionLayout(text: string): string {
  const at = text.indexOf('~');
  return at < 0 ? 'r1' : text.slice(0, at);
}
export function parseAction(encoded: unknown): PublicAction | null {
  if (typeof encoded !== 'string') return null;
  const layout = actionLayout(encoded);
  if (!layoutValid(layout)) return null;
  const text = encoded.slice(encoded.indexOf('~') + 1);
  const [body, end, ...rest] = text.split(';');
  if (body === undefined || rest.length > 0) return null;
  const parsed = parseBody(body, sizeFor(layout));
  const ending = parseEnd(end);
  if (parsed === null || ending === false) return null;
  return { ...parsed, end: ending };
}

export function formatAction(action: PublicAction, ruleset = 'r1'): string {
  const prefix = ruleset === 'r1' ? '' : ruleset + '~';
  return prefix + actionBody(action, sizeFor(ruleset));
}
function actionBody(action: PublicAction, size: number) {
  const end = action.end === null ? '' : `;end:${action.end.join(',')}`;
  if (action.kind === 'decision') return action.decision + end;
  if (action.kind === 'pass') return `pass${end}`;
  if (action.kind === 'exchange') return `swap:${action.count}${end}`;
  return `play:${[...action.placed]
    .sort((a, b) => a.cell - b.cell)
    .map(
      (p) =>
        `${cellName(p.cell, size)}${p.blank ? p.letter.toLowerCase() : p.letter}`
    )
    .join('.')}${end}`;
}
