type WarmGames = () => Promise<void>;

const warmup: { games: WarmGames } = { games: () => Promise.resolve() };

export function warmGamesWith(games: WarmGames): void {
  warmup.games = games;
}

export async function loadAfterWarmup<T>(load: () => Promise<T>): Promise<T> {
  await warmup.games().catch(() => undefined);
  return load();
}
