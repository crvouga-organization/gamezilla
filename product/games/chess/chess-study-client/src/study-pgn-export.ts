import {
  type Entry,
  isBook,
  LIMIT,
  LINE_NAME_LIMIT,
  type StudyPath,
  savedBranches,
  startsWith,
} from './study-entries';
import {
  branchNotes,
  COMMENT_LIMIT,
  MARK_LIMIT,
  NAG_LIMIT,
  type Notes,
  pgnNotes,
} from './study-notes';
import {
  canonicalPosition,
  play,
  START,
  type StudyMove,
} from './study-position';

const { indexNotes, notesFor } = branchNotes;

export const MAX_MOVES = 256;
const HEADER_BUDGET = LIMIT * (256 + 2 * LINE_NAME_LIMIT);
const MOVE_BUDGET =
  COMMENT_LIMIT +
  NAG_LIMIT * ' $255'.length +
  MARK_LIMIT * ' [%cal Ge2e4]'.length +
  48;
export const PGN_LIMIT = HEADER_BUDGET + MAX_MOVES * MOVE_BUDGET;

export const NAME_TAG = 'StudyLine';
export function moveNumber(fen: string) {
  const fields = fen.split(' ');
  return fields[5] + (fields[1] === 'b' ? '...' : '.');
}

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
