import { withoutClockTags } from '@pkgs/chess-rules-shared-ts/moves';
import type { Entry, StudyPath } from './study-book';

export const COMMENT_LIMIT = 200;
export const NAG_LIMIT = 6;
export const MARK_LIMIT = 16;
export const GLYPHS = ['!', '?', '!!', '??', '!?', '?!'] as const;
export type MoveNote = {
  readonly comment: string;
  readonly nags: readonly number[];
  readonly marks?: readonly string[];
};
export type Notes = Readonly<Record<number, MoveNote>>;
export const EMPTY_NOTE: MoveNote = { comment: '', nags: [] };

export function validMark(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[GRYB][a-h][1-8](?:[a-h][1-8])?$/.test(value) &&
    value.slice(1, 3) !== value.slice(3)
  );
}

function validMarks(value: unknown): value is readonly string[] {
  if (!Array.isArray(value) || value.length > MARK_LIMIT) return false;
  const shapes = new Set<string>();
  for (const mark of value) {
    if (!validMark(mark)) return false;
    shapes.add(mark.slice(1));
  }
  return shapes.size === value.length;
}

function toggleMark(note: MoveNote, mark: string): MoveNote | null {
  if (!validMark(mark) || !isNote(note)) return null;
  const marks = note.marks ?? [];
  const shape = mark.slice(1);
  const index = marks.findIndex((saved) => saved.slice(1) === shape);
  if (index < 0) {
    if (marks.length >= MARK_LIMIT) return null;
    return { ...note, marks: [...marks, mark] };
  }
  if (marks[index] === mark)
    return { ...note, marks: marks.toSpliced(index, 1) };
  return { ...note, marks: marks.with(index, mark) };
}

function compatibleMarks(a: readonly string[] = [], b: readonly string[] = []) {
  return (
    !a.length ||
    !b.length ||
    (a.length === b.length && a.every((mark) => b.includes(mark)))
  );
}

function markTags(marks: readonly string[] = []) {
  const groups: string[][] = [];
  for (const mark of marks) {
    const last = groups.at(-1);
    if (last && last[0]?.length === mark.length) last.push(mark);
    else groups.push([mark]);
  }
  return groups
    .map((group) => {
      const tag = group[0]?.length === 3 ? 'csl' : 'cal';
      return '[%' + tag + ' ' + group.join(',') + ']';
    })
    .join(' ');
}

function readMarks(text: string, previous: readonly string[] = []) {
  const marks = new Set(previous);
  const comment = text.replaceAll(
    /\[%(cal|csl)\s([^\[\]]*)\][ \t]*/g,
    (token: string, kind: string, list: string, offset: number) => {
      const values = list.split(',').map((value) => value.trim());
      const size = kind === 'csl' ? 3 : 5;
      if (!values.every((mark) => mark.length === size && validMark(mark)))
        return token;
      for (const mark of values) marks.add(mark);
      return /\S/.test(text[offset - 1] ?? '') && /\s$/.test(token) ? ' ' : '';
    }
  );
  return { comment: comment.trim(), marks: [...marks] };
}

function annotated(san: string, note: MoveNote | undefined) {
  if (!note) return { move: san, numberBlack: false };
  const glyphs = note.nags.map((n) => ` $${n}`).join('');
  const opening = readMarks(note.comment).marks.length > 0;
  const prefix = opening ? '{' + note.comment + '} ' : '';
  const text = [opening ? '' : note.comment, markTags(note.marks)]
    .filter(Boolean)
    .join(' ');
  return {
    move: prefix + san + glyphs + (text ? ' {' + text + '}' : ''),
    numberBlack: !!text,
  };
}

function appendComment(
  text: string,
  previous: MoveNote | undefined,
  pending: string
) {
  const prose = withoutClockTags(text);
  const parsed = previous && readMarks(prose, previous.marks);
  const comment = [previous?.comment ?? pending, parsed?.comment ?? prose]
    .filter(Boolean)
    .join('\n');
  return {
    comment,
    nags: previous?.nags ?? [],
    ...(parsed?.marks.length ? { marks: parsed.marks } : {}),
  };
}

function editPly(notes: Notes | undefined, ply: number, note: MoveNote) {
  const { comment, nags } = note;
  const marks = note.marks ?? notes?.[ply]?.marks;
  if (marks?.length) return { ...notes, [ply]: { comment, nags, marks } };
  if (comment.trim() || nags.length)
    return { ...notes, [ply]: { comment, nags } };
  const updated: Record<number, MoveNote> = {};
  for (const [key, value] of Object.entries(notes ?? {})) {
    const entryPly = Number(key);
    if (entryPly !== ply) updated[entryPly] = value;
  }
  return updated;
}

export function validComment(text: string) {
  return text.length <= COMMENT_LIMIT && !/[{}]/.test(text);
}

function validNag(n: unknown) {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 255;
}

function validNags(nags: unknown) {
  return (
    Array.isArray(nags) && nags.length <= NAG_LIMIT && nags.every(validNag)
  );
}

export function isNote(value: unknown): value is MoveNote {
  if (!value || typeof value !== 'object') return false;
  if (!('comment' in value) || !('nags' in value)) return false;
  const { comment, nags } = value;
  return (
    typeof comment === 'string' &&
    validComment(comment) &&
    validNags(nags) &&
    (!('marks' in value) || validMarks(value.marks))
  );
}

function validNotes(value: unknown, length: number) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value).every(
    ([ply, note]) =>
      /^[1-9]\d*$/.test(ply) && Number(ply) <= length && isNote(note)
  );
}

function withNotes(entry: Entry, notes: Notes): Entry {
  if (Object.keys(notes).length) return { ...entry, notes };
  const { notes: _previous, ...line } = entry;
  return line;
}

export type NoteNode = {
  readonly children: Map<string, NoteNode>;
  note?: MoveNote;
};

function child(index: Map<string, NoteNode>, key: string): NoteNode {
  let node = index.get(key);
  if (!node) {
    node = { children: new Map() };
    index.set(key, node);
  }
  return node;
}

function compatibleNotes(a: MoveNote, b: MoveNote) {
  if (a.comment && b.comment && a.comment !== b.comment) return false;
  if (a.nags.length && b.nags.length && a.nags.join() !== b.nags.join())
    return false;
  return compatibleMarks(a.marks, b.marks);
}

function mergeNotes(a: MoveNote, b: MoveNote): MoveNote | null {
  if (!compatibleNotes(a, b)) return null;
  const marks = a.marks?.length ? a.marks : b.marks;
  return {
    comment: a.comment || b.comment,
    nags: a.nags.length ? a.nags : b.nags,
    ...(marks?.length ? { marks } : {}),
  };
}

function indexNotes(lines: readonly Entry[]) {
  const index = new Map<string, NoteNode>();
  for (const line of lines) {
    if (line.result !== 'branch' || !line.notes) continue;
    let node = child(index, line.position);
    for (const [i, action] of line.actions.entries()) {
      node = child(node.children, action);
      const note = line.notes[i + 1];
      if (!note) continue;
      const merged = node.note ? mergeNotes(node.note, note) : note;
      if (!merged) return null;
      node.note = merged;
    }
  }
  return index;
}

function notesFor(
  path: StudyPath,
  index: ReadonlyMap<string, NoteNode>,
  written?: Set<NoteNode>
) {
  const notes: Record<number, MoveNote> = {};
  let node = index.get(path.position);
  for (const [i, action] of path.actions.entries()) {
    node = node?.children.get(action);
    if (!node) break;
    if (!node.note || written?.has(node)) continue;
    notes[i + 1] = node.note;
    written?.add(node);
  }
  return notes;
}

export const pgnNotes = { annotated, appendComment };
export const branchNotes = {
  editPly,
  indexNotes,
  notesFor,
  toggleMark,
  withNotes,
  validNotes,
};
