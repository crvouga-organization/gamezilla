import {
  type FenFields,
  fenConsistencyError,
  parseFen,
  serializeFen,
} from '@product/chess-rules-shared/fen';
import { applySan, positionStatus } from '@product/chess-rules-shared/moves';
import { PRODUCT_NAME } from '@product/product-identity-shared/product-identity';
import {
  type Entry,
  isBook,
  LIMIT,
  LINE_NAME_LIMIT,
  type StudyPath,
  startsWith,
  validLineName,
} from './study-book';
import { play, START, type StudyMove } from './study-lines';
import {
  branchNotes,
  COMMENT_LIMIT,
  EMPTY_NOTE,
  GLYPHS,
  isNote,
  MARK_LIMIT,
  type MoveNote,
  NAG_LIMIT,
  type Notes,
  pgnNotes,
} from './study-notes';

import { savedBranches } from './study-session';

const { indexNotes, notesFor, withNotes } = branchNotes;

export const MAX_MOVES = 256;
const HEADER_BUDGET = LIMIT * (256 + 2 * LINE_NAME_LIMIT);
const MOVE_BUDGET =
  COMMENT_LIMIT +
  NAG_LIMIT * ' $255'.length +
  MARK_LIMIT * ' [%cal Ge2e4]'.length +
  48;
export const PGN_LIMIT = HEADER_BUDGET + MAX_MOVES * MOVE_BUDGET;

const NAME_TAG = 'StudyLine';
const NAME_TAGS = [NAME_TAG, PRODUCT_NAME.replaceAll(/\s+/g, '') + 'Line'];

function nameTags(names: readonly (string | undefined)[]) {
  return names
    .map((name, index) => {
      if (!name) return '';
      const escaped = name.replaceAll(/["\\]/g, '\\$&');
      return `[${NAME_TAG}${index + 1} "${escaped}"]\n`;
    })
    .join('');
}

function gameText(position: string, text: string, tags: string) {
  const setup = position === START ? '' : `[SetUp "1"]\n[FEN "${position}"]\n`;
  return `${setup}${tags}[Result "*"]\n\n${text} *`;
}

export function exportLine(
  position: string,
  moves: readonly StudyMove[],
  notes: Notes = {}
): string | null {
  return exportStudy([
    lineEntry({ position, actions: moves.map((move) => move.uci) }, notes),
  ]);
}

export function lineEntry(path: StudyPath, notes: Notes = {}): Entry {
  return {
    ...path,
    result: 'branch',
    notes: Object.fromEntries(
      Object.entries(notes).filter(
        ([ply]) => Number(ply) <= path.actions.length
      )
    ),
  };
}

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

export const FEN_LIMIT = 128;

function possibleMaterial(pieces: string) {
  const count = (piece: string) => pieces.split(piece).length - 1;
  const bishopColors = new Set(
    pieces
      .split('/')
      .flatMap((rank, row) =>
        Array.from(rank.matchAll(/b/g), (bishop) => (row + bishop.index) % 2)
      )
  );
  const promotions =
    Math.max(0, count('q') - 1) +
    Math.max(0, count('r') - 2) +
    (count('b') - bishopColors.size) +
    Math.max(0, count('n') - 2);
  return count('p') + promotions <= 8;
}

function validCounters(fields: FenFields) {
  return (
    Number.isSafeInteger(fields.fullmoveNumber) &&
    Number.isSafeInteger(fields.halfmoveClock) &&
    (fields.enPassant === '-' || fields.halfmoveClock === 0)
  );
}

function kingSafeBeforeDoublePush(fields: FenFields, expanded: string) {
  if (fields.enPassant === '-') return true;
  const ranks = expanded.split('/').map((row) => [...row]);
  const blackPushed = fields.sideToMove === 'w';
  const origin = ranks[blackPushed ? 1 : 6];
  const destination = ranks[blackPushed ? 3 : 4];
  if (!origin || !destination) return false;
  const file = fields.enPassant.charCodeAt(0) - 'a'.charCodeAt(0);
  origin[file] = blackPushed ? 'p' : 'P';
  destination[file] = '.';
  const placement = ranks
    .map((row) => row.join(''))
    .join('/')
    .replace(/\.+/g, (space) => String(space.length));
  const before = serializeFen({ ...fields, placement, enPassant: '-' });
  return positionStatus(before)?.isCheck === false;
}

export function canonicalPosition(fen: string) {
  if (fen.length > FEN_LIMIT) return null;
  const parsed = parseFen(fen);
  if (!parsed.ok || fenConsistencyError(parsed.fields)) return null;
  const fields = parsed.fields;
  const expanded = fields.placement.replace(/[1-8]/g, (n) =>
    '.'.repeat(Number(n))
  );
  if (
    !validCounters(fields) ||
    !possibleMaterial(expanded.replace(/[A-Z]/g, '.')) ||
    !possibleMaterial(expanded.replace(/[a-z]/g, '.').toLowerCase()) ||
    !kingSafeBeforeDoublePush(fields, expanded)
  )
    return null;
  const previousSide = serializeFen({
    ...fields,
    sideToMove: fields.sideToMove === 'w' ? 'b' : 'w',
    enPassant: '-',
  });
  if (positionStatus(previousSide)?.isCheck !== false) return null;
  return serializeFen(fields);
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

function readTags(source: string) {
  const header = pgnHeader(source);
  if (!header) return null;
  const { tags, offset } = header;
  const position = startingPosition(tags);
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
      return next === null ? null : { moves, next };
    }
    moves.push(moveToken(match));
  }
  return requireResult || result !== undefined ? null : { moves, next: '' };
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

type Branch = {
  fen: string;
  children: Map<string, Branch>;
  move: string;
  numberBlack: boolean;
  variation?: Entry;
};

function needsNumber(node: Branch, move: string, number: string) {
  return node.numberBlack || move.startsWith('{') || !number.endsWith('...');
}

function renderMoves(root: Branch, mainLine: Entry) {
  const names = [mainLine.lineName];
  const pending: (Branch | string)[] = [root];
  const output: string[] = [];
  const maxTokens = 1 + MAX_MOVES + 2 * LIMIT;
  for (let i = 0; i < maxTokens; i++) {
    const node = pending.pop();
    if (typeof node === 'string') {
      output.push(node);
      continue;
    }
    if (!node) break;
    if (node.variation) names.push(node.variation.lineName);
    const [main, ...others] = node.children.values();
    if (!main) continue;
    const number = moveNumber(node.fen);
    if (needsNumber(node, main.move, number)) output.push(' ', number);
    output.push(' ', main.move);
    pending.push(main);
    for (const other of others.reverse())
      pending.push(')', other, ' (' + number + ' ' + other.move);
  }
  return pending.length ? null : { moves: output.join('').trimStart(), names };
}

function addLine(nodes: Branch[], line: Entry, notes: Notes) {
  let parent = nodes[0];
  if (!parent || !line.actions.length) return false;
  for (const [index, action] of line.actions.entries()) {
    let child: Branch | undefined = parent.children.get(action);
    if (!child) {
      if (nodes.length > MAX_MOVES) return false;
      const move = play(parent.fen, action);
      if (!move || move.uci !== action) return false;
      const note = notes[index + 1];
      child = {
        fen: move.fen,
        children: new Map(),
        ...pgnNotes.annotated(move.san, note),
      };
      const first = parent.children.values().next().value;
      if (first) {
        first.numberBlack = true;
        child.variation = line;
      }
      parent.children.set(action, child);
      nodes.push(child);
    }
    parent = child;
  }
  return true;
}

function renderTree(position: string, lines: readonly Entry[]) {
  const index = indexNotes(lines);
  if (!index || !lines[0]) return null;
  const root: Branch = {
    fen: position,
    children: new Map(),
    move: '',
    numberBlack: true,
  };
  const nodes = [root];
  for (const line of lines) {
    if (!addLine(nodes, line, notesFor(line, index))) return null;
  }
  const tree = renderMoves(root, lines[0]);
  if (!tree) return null;
  return {
    ...tree,
    count: nodes.length - 1,
    leaves: nodes.filter((node) => !node.children.size).length,
  };
}

export function exportVariations(
  book: readonly Entry[],
  path: StudyPath
): string | null {
  return exportStudy(variationLines(book, path));
}

export function variationLines(book: readonly Entry[], path: StudyPath) {
  const lines = savedBranches(book, path.position);
  const main = lines.findIndex((line) => startsWith(line, path));
  if (main > 0) lines.unshift(...lines.splice(main, 1));
  return lines;
}

export function exportStudy(
  book: readonly Entry[],
  names: 'private' | 'include' = 'private'
): string | null {
  const games: string[] = [];
  return visitStudy(book, names, (game) => games.push(game))
    ? games.join('\n\n')
    : null;
}

export function visitStudy(
  book: readonly Entry[],
  names: 'private' | 'include',
  emit: (game: string) => void
) {
  if (!isBook(book)) return null;
  const branches = book.filter((entry) => entry.result === 'branch');
  if (!branches.length) return null;
  const roots = Map.groupBy(branches, (line) =>
    canonicalPosition(line.position)
  );
  let length = (roots.size - 1) * '\n\n'.length;
  let remaining = MAX_MOVES;
  for (const [position, lines] of roots) {
    if (!position) return null;
    const tree = renderTree(
      position,
      lines.map((line) => ({ ...line, position }))
    );
    if (!tree || tree.leaves !== lines.length || tree.count > remaining)
      return null;
    remaining -= tree.count;
    const tags = names === 'include' ? nameTags(tree.names) : '';
    const game = gameText(position, tree.moves, tags);
    length += game.length;
    if (length > PGN_LIMIT) return null;
    emit(game);
  }
  return roots.size;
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

function moveNumber(fen: string) {
  const fields = fen.split(' ');
  return fields[5] + (fields[1] === 'b' ? '...' : '.');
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
