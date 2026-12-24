const QUICK_PLAY_KINDS = ['computer', 'person', 'puzzle'] as const;
export type QuickPlayKind = (typeof QUICK_PLAY_KINDS)[number];

export function quickPlayKind(value: unknown): QuickPlayKind | null {
  return QUICK_PLAY_KINDS.find((kind) => kind === value) ?? null;
}
