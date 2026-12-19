import type { Entry, StudyPath } from './study-book';

export const COMMENT_LIMIT = 200;
export const NAG_LIMIT = 6;
export const GLYPHS = ['!', '?', '!!', '??', '!?', '?!'] as const;
export type MoveNote = {
  readonly comment: string;
  readonly nags: readonly number[];
};
export type Notes = Readonly<Record<number, MoveNote>>;
export const EMPTY_NOTE: MoveNote = { comment: '', nags: [] };

export function validComment(text: string) {
  return text.length <= COMMENT_LIMIT && !/[{}]/.test(text);
}

function validNag(n: unknown) {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 255;
}

export function isNote(value: unknown): value is MoveNote {
  if (!value || typeof value !== 'object') return false;
  if (!('comment' in value) || !('nags' in value)) return false;
  const { comment, nags } = value;
  return (
    typeof comment === 'string' &&
    validComment(comment) &&
    Array.isArray(nags) &&
    nags.length <= NAG_LIMIT &&
    nags.every(validNag)
  );
}

export function validNotes(value: unknown, length: number) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value).every(
    ([ply, note]) =>
      /^[1-9]\d*$/.test(ply) && Number(ply) <= length && isNote(note)
  );
}

export function withNotes(entry: Entry, notes: Notes): Entry {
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

function mergeNotes(a: MoveNote, b: MoveNote): MoveNote | null {
  if (a.comment && b.comment && a.comment !== b.comment) return null;
  if (a.nags.length && b.nags.length && a.nags.join() !== b.nags.join())
    return null;
  return {
    comment: a.comment || b.comment,
    nags: a.nags.length ? a.nags : b.nags,
  };
}

export function indexNotes(lines: readonly Entry[]) {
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

export function notesFor(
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
