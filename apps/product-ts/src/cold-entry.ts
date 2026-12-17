export function startsOnColdShell(visit: {
  readonly document: { querySelector(selector: string): unknown };
  readonly pathname: string;
  readonly hasLocalDatabase: boolean;
}): boolean {
  if (visit.pathname !== '/' || visit.hasLocalDatabase) return false;
  return visit.document.querySelector('[data-fresh-landing-shell]') === null;
}
