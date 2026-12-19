export function historyNotation(labels: readonly string[]) {
  const ends = new Map<number, number>();
  const starts: number[] = [];
  let text = '';
  for (const [index, label] of labels.entries()) {
    if (index > 0) text += ' ';
    starts.push(text.length);
    text += label.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
    ends.set(text.length, index + 1);
  }
  return (term: string): number | undefined => {
    if (!term) return undefined;
    for (const start of starts) {
      const ply = ends.get(start + term.length);
      if (ply !== undefined && text.startsWith(term, start)) return ply;
    }
    return undefined;
  };
}

export function historyMoveIndex() {
  const indexes = new WeakMap<
    readonly string[],
    ReturnType<typeof historyNotation>
  >();
  return (moves?: readonly string[]) => {
    if (!moves?.length) return undefined;
    const known = indexes.get(moves);
    if (known) return known;
    const find = historyNotation(moves);
    indexes.set(moves, find);
    return find;
  };
}
