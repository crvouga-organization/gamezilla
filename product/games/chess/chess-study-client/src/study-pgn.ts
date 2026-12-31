import { chess960FromFen } from '@product/chess-rules-shared/chess960-position';
import { applySan } from '@product/chess-rules-shared/move-notation';
import { PRODUCT_NAME } from '@product/product-identity-shared/product-identity';
import { type Entry, LIMIT, validLineName } from './study-entries';
import {
  branchNotes,
  EMPTY_NOTE,
  GLYPHS,
  isNote,
  type MoveNote,
  pgnNotes,
} from './study-notes';
import { MAX_MOVES, moveNumber, NAME_TAG, PGN_LIMIT } from './study-pgn-export';
import { canonicalPosition, START, type StudyMove } from './study-position';

export {
  exportLine,
  exportStudy,
  exportVariations,
  MAX_MOVES,
  PGN_LIMIT,
} from './study-pgn-export';
export { canonicalPosition } from './study-position';

const { withNotes } = branchNotes;

const NAME_TAGS = [NAME_TAG, PRODUCT_NAME.replaceAll(/\s+/g, '') + 'Line'];

function startingPosition(tags: Map<string, string>) {
  const variant = tags.get('Variant')?.trim();
  if (
    variant !== undefined &&
    !/^(?:standard(?: chess)?|chess|normal|classical|from position)$/i.test(
      variant
    )
  )
    return null;
  const setup = tags.get('SetUp');
  if (setup !== undefined && setup !== (tags.has('FEN') ? '1' : '0'))
    return null;
  return canonicalPosition(tags.get('FEN') ?? START);
}

export function pgnHeader(source: string) {
  const tags = new Map<string, string>();
  const tag = /\[\s*([A-Za-z0-9_]+)\s+"((?:[^"\\\r\n]|\\["\\])*)"\s*\]\s*/gy;
  let offset = 0;
  for (const match of source.matchAll(tag)) {
    const [, key, value] = match;
    if (!key || value === undefined || tags.has(key)) return null;
    tags.set(key, value);
    offset += match[0].length;
  }
  return { tags, offset };
}

function replayPosition(tags: Map<string, string>) {
  if (tags.get('Variant') !== 'Chess960') return startingPosition(tags);
  if ((tags.get('SetUp') ?? '1') !== '1') return null;
  return chess960FromFen(tags.get('FEN') ?? '');
}

function readTags(source: string, start = startingPosition) {
  const header = pgnHeader(source);
  if (!header) return null;
  const { tags, offset } = header;
  const position = start(tags);
  if (!position) return null;
  return {
    position,
    tags,
    body: source.slice(offset),
    result: tags.get('Result'),
    event: tags
      .get('Event')
      ?.replaceAll(/\\(["\\])/g, '$1')
      .trim(),
  };
}

function followingGame(tail: string) {
  const separators = /\s+|\{[^{}]*\}|;[^\r\n]*/gy;
  let offset = 0;
  let next = -1;
  for (const [token] of tail.matchAll(separators)) {
    offset += token.length;
    if (next < 0 && /^\s/.test(token) && /[\r\n]/.test(token)) next = offset;
  }
  if (offset === tail.length) return '';
  if (next < 0) return null;
  return tail.slice(tail[offset] === '[' ? offset : next);
}

function moveToken([token, number, black]: RegExpMatchArray) {
  return number ? number + (black ? '...' : '.') : token;
}

function movetext(
  body: string,
  result: string | undefined,
  requireResult: boolean
) {
  const moves: string[] = [];
  const tokens =
    /\s+|\{[^{}]*\}|;[^\r\n]*|(\d+)\s*\.(\s+\.\.\.|\s*\.\s*\.)?|[()*]|\$\d+|[^\s(){};$*]+|./g;
  for (const match of body.matchAll(tokens)) {
    const [token] = match;
    if (/^\s/.test(token)) continue;
    if (/^(?:1-0|0-1|1\/2-1\/2|\*)$/.test(token)) {
      if (result !== undefined && result !== token) return null;
      const next = followingGame(body.slice(match.index + token.length));
      return next === null ? null : { moves, next, result: token };
    }
    moves.push(moveToken(match));
  }
  return requireResult || result !== undefined
    ? null
    : { moves, next: '', result: '*' };
}

function sanMove(
  fen: string,
  token: string,
  comment: string
): NotedMove | null {
  if (token.length > 12) return null;
  const suffix = token.match(/[!?]{1,2}$/)?.[0];
  const san = token
    .slice(0, token.length - (suffix?.length ?? 0))
    .replaceAll('0', 'O');
  const move = applySan(fen, san);
  if (!move || move.san !== san) return null;
  const noted = { ...move, note: { ...EMPTY_NOTE, comment } };
  if (suffix && !addGlyph(noted, suffix)) return null;
  return noted;
}

type NotedMove = Pick<StudyMove, 'fen' | 'san' | 'uci'> & { note: MoveNote };
type Line = { moves: NotedMove[]; start: number };

export type PgnGame = {
  readonly event: string | undefined;
  readonly opening: string;
  readonly entries: Entry[];
};

function opening(moves: NotedMove[]) {
  const first = moves.slice(0, 6).map((move) => move.san);
  if (first.length < moves.length) first.push('…');
  return first.join(' ');
}

function gameEntries(
  position: string,
  lines: Line[],
  tags: Map<string, string>
) {
  const entries = lines.map((line) => toEntry(position, line));
  for (const [key, value] of tags) {
    const prefix = NAME_TAGS.find((name) => key.startsWith(name));
    if (!prefix) continue;
    const number = key.slice(prefix.length);
    if (!/^[1-9]\d*$/.test(number)) return null;
    const index = Number(number) - 1;
    const entry = entries[index];
    const lineName = value.replaceAll(/\\(["\\])/g, '$1');
    if (!entry || entry.lineName || !validLineName(lineName)) return null;
    entries[index] = { ...entry, lineName };
  }
  return entries;
}

export function parseGames(source: string): PgnGame[] | null {
  if (source.length > PGN_LIMIT) return null;
  let text = source.trim();
  const games: PgnGame[] = [];
  let remaining = LIMIT;
  const budget = { moves: MAX_MOVES };
  for (let i = 0; i < LIMIT; i++) {
    const game = readTags(text);
    if (!game) return null;
    const parsed = movetext(game.body, game.result, i > 0);
    if (!parsed) return null;
    const lines = parseLines(game.position, parsed.moves, budget);
    if (!lines?.[0] || lines.length > remaining) return null;
    const entries = gameEntries(game.position, lines, game.tags);
    if (!entries) return null;
    remaining -= lines.length;
    games.push({
      event: game.event,
      opening: opening(lines[0].moves),
      entries,
    });
    if (!parsed.next) return games;
    text = parsed.next;
  }
  return null;
}

export function importPgn(source: string): Entry[] | null {
  return parseGames(source)?.flatMap((game) => game.entries) ?? null;
}

function addGlyph(move: NotedMove, token: string) {
  const nag = token.startsWith('$')
    ? Number(token.slice(1))
    : GLYPHS.findIndex((glyph) => glyph === token) + 1;
  const note = { ...move.note, nags: [...move.note.nags, nag] };
  if (!isNote(note)) return false;
  move.note = note;
  return true;
}

function commentText(token: string) {
  if (token.startsWith(';')) return token.slice(1).trim();
  if (!token.startsWith('{') || !token.endsWith('}')) return;
  return token.slice(1, -1).trim().replaceAll(/\r\n?/g, '\n');
}

function toEntry(position: string, line: Line): Entry {
  const notes: Record<number, MoveNote> = {};
  for (const [i, { note }] of line.moves.entries())
    if (note.comment || note.nags.length || note.marks?.length)
      notes[i + 1] = note;
  return withNotes(
    {
      position,
      actions: line.moves.map((move) => move.uci),
      result: 'branch',
    },
    notes
  );
}

function previousMove(line: Line, numbered: boolean) {
  return !numbered && line.moves.length > line.start
    ? line.moves.at(-1)
    : undefined;
}

function parseLines(
  position: string,
  tokens: string[],
  budget: { moves: number }
): Line[] | null {
  const parents: Line[] = [];
  let line: Line = { moves: [], start: 0 };
  const lines = [line];
  let numbered = false;
  let pending = '';
  function variation(token: string) {
    const count = line.moves.length;
    if (numbered || count <= line.start) return false;
    if (token === '(') {
      if (lines.length >= LIMIT) return false;
      parents.push(line);
      line = { moves: line.moves.slice(0, -1), start: count - 1 };
      lines.push(line);
    } else {
      const parent = parents.pop();
      if (!parent) return false;
      line = parent;
    }
    return true;
  }
  function readMove(token: string) {
    const fen = line.moves.at(-1)?.fen ?? position;
    if (/^\d+\./.test(token)) {
      if (numbered || token !== moveNumber(fen)) return false;
      numbered = true;
      return true;
    }
    if (--budget.moves < 0) return false;
    const move = sanMove(fen, token, pending);
    if (!move) return false;
    line.moves.push(move);
    pending = '';
    numbered = false;
    return true;
  }
  function readToken(token: string) {
    if (token === '(' || token === ')') return variation(token);
    const last = previousMove(line, numbered);
    if (/^(?:\$\d+|[!?]{1,2})$/.test(token))
      return !!last && addGlyph(last, token);
    const text = commentText(token);
    if (text === undefined) return readMove(token);
    const note = pgnNotes.appendComment(text, last?.note, pending);
    if (!isNote(note)) return false;
    if (last) last.note = note;
    else pending = note.comment;
    return true;
  }
  if (!tokens.every(readToken)) return null;
  if (parents.length || numbered || !line.moves.length) return null;
  return lines;
}

export function readReplayPgn(source: string) {
  if (source.length > PGN_LIMIT) return null;
  const game = readTags(source.trim(), replayPosition);
  if (!game) return null;
  const parsed = movetext(game.body, game.result, false);
  if (!parsed || parsed.next) return null;
  const line =
    parsed.moves.length === 0 && game.result
      ? []
      : parseLines(game.position, parsed.moves, { moves: 2048 })?.[0]?.moves;
  if (!line) return null;
  let position = game.position;
  const moves = line.map(({ uci, san, fen }) => {
    const before = position;
    position = fen;
    return {
      action: uci,
      label: san,
      before,
      after: fen,
      side:
        before.split(' ')[1] === 'w' ? ('white' as const) : ('black' as const),
    };
  });
  return { position, moves, result: parsed.result };
}
