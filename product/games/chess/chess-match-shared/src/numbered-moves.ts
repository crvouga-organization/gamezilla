/**
 * Move text with its numbers, counted on from the position it starts in. Black's
 * move repeats the number at the start, and after a move that `interrupted`
 * says a comment follows.
 */
export function numberedMoves(
  start: string,
  labels: readonly string[],
  interrupted: (ply: number) => boolean = () => false
): string[] {
  const [, side, , , , first] = start.split(' ');
  const offset = side === 'b' ? 1 : 0;
  return labels.map((label, index) => {
    const number = Number(first) + Math.floor((index + offset) / 2);
    if ((index + offset) % 2 === 0) return `${number}. ${label}`;
    return index === 0 || interrupted(index) ? `${number}... ${label}` : label;
  });
}
