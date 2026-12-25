export function actorName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1, -'.actor.ts'.length);
}
