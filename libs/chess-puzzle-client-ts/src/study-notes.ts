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
  const { position, actions, result } = entry;
  return { position, actions, result };
}

function pathKey(path: StudyPath, ply: number) {
  return path.position + '|' + path.actions.slice(0, ply).join(' ');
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
  const index = new Map<string, MoveNote>();
  for (const line of lines) {
    if (line.result !== 'branch' || !line.notes) continue;
    for (const [ply, note] of Object.entries(line.notes)) {
      const key = pathKey(line, Number(ply));
      const previous = index.get(key);
      const merged = previous ? mergeNotes(previous, note) : note;
      if (!merged) return null;
      index.set(key, merged);
    }
  }
  return index;
}

export function notesFor(
  path: StudyPath,
  index: ReadonlyMap<string, MoveNote>
) {
  const notes: Record<number, MoveNote> = {};
  if (index.size) {
    for (let ply = 1; ply <= path.actions.length; ply++) {
      const note = index.get(pathKey(path, ply));
      if (note) notes[ply] = note;
    }
  }
  return notes;
}
