export function isStaleRoomRevision(
  currentRevision: number,
  revision: number
): boolean {
  return currentRevision !== revision;
}
