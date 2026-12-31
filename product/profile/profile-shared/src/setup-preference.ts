import * as z from 'zod';

const game = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const preset = z.string().regex(/^[a-z0-9][a-z0-9+-]{0,31}$/);
export const setupPreference = z.strictObject({ game, preset });
const saved = z.record(game, preset);
const MAX_GAMES = 32;

export function savedSetupPresets(raw: unknown): Record<string, string> {
  if (typeof raw !== 'string') return {};
  try {
    return saved.safeParse(JSON.parse(raw)).data ?? {};
  } catch {
    return {};
  }
}

export function withSetupPreset(
  raw: unknown,
  next: z.infer<typeof setupPreference>
): string {
  const entries = Object.entries(savedSetupPresets(raw)).filter(
    ([id]) => id !== next.game
  );
  return JSON.stringify(
    Object.fromEntries([...entries, [next.game, next.preset]].slice(-MAX_GAMES))
  );
}
