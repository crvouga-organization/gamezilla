type QuietRegistration = {
  readonly mark: (quiet: boolean) => void;
  quiet: boolean;
};

const marks = new Map<string, QuietRegistration>();

export function noteSpaceQuiet(clientId: string, quiet: boolean): void {
  const device = marks.get(clientId);
  if (device !== undefined) device.quiet = quiet;
}

export function spaceClientIsQuiet(clientId: string): boolean {
  return marks.get(clientId)?.quiet === true;
}

export function registerSpaceQuiet(
  clientId: string,
  mark: (quiet: boolean) => void
): () => void {
  const device = { mark, quiet: false };
  marks.set(clientId, device);
  return () => {
    if (marks.get(clientId) === device) marks.delete(clientId);
  };
}

export function markSpaceQuiet(clientId: string, quiet: boolean): void {
  marks.get(clientId)?.mark(quiet);
}
