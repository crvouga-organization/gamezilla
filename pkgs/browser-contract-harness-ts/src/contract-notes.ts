const heard: string[] = [];

export function hear(what: string): void {
  heard.push(what);
}

export function takeHeard(): readonly string[] {
  return heard.splice(0);
}

export function nameOf(error: unknown): string {
  return error instanceof Error || error instanceof DOMException
    ? error.name
    : String(error);
}

export function attempt<T>(work: () => T): T | string {
  try {
    return work();
  } catch (error: unknown) {
    return nameOf(error);
  }
}
