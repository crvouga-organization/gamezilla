export type EndOfPiece = (text: string, at: number) => number | undefined;

export function endAfter(text: string, mark: string, from: number): number {
  const at = text.indexOf(mark, from);
  return at === -1 ? text.length : at + mark.length;
}

export function rewritePieces(
  text: string,
  endOfPiece: EndOfPiece,
  rewrite: (piece: string) => string
): string {
  let written = '';
  let read = 0;
  for (let at = 0; at < text.length; at++) {
    const end = at < read ? undefined : endOfPiece(text, at);
    if (end === undefined) continue;
    written += text.slice(read, at) + rewrite(text.slice(at, end));
    read = end;
  }
  return written + text.slice(read);
}
