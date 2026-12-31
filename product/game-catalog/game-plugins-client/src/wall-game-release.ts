// @io-wall-ok network
import { setPausedGames } from '@platform/turn-game-shared/game-capabilities';
export type GameModules = ReadonlyMap<string, () => Promise<unknown>>;

function validModule(
  value: unknown
): value is { family: string; file: string; integrity: string } {
  return (
    value !== null &&
    typeof value === 'object' &&
    'family' in value &&
    typeof value.family === 'string' &&
    'file' in value &&
    typeof value.file === 'string' &&
    /^assets\/[\w-]+-[\w-]{8,}\.js$/.test(value.file) &&
    'integrity' in value &&
    typeof value.integrity === 'string' &&
    /^sha256-[A-Za-z0-9+/]{43}=$/.test(value.integrity)
  );
}

export function modulesForHost(
  host: URL,
  data: unknown,
  load: (href: string, integrity: string) => Promise<unknown>
): GameModules {
  const result = new Map<string, () => Promise<unknown>>();
  if (
    !data ||
    typeof data !== 'object' ||
    !('host' in data) ||
    data.host !== host.pathname.slice(1) ||
    !('ui' in data) ||
    !Array.isArray(data.ui)
  )
    return result;
  if ('paused' in data && Array.isArray(data.paused))
    setPausedGames(
      data.paused.filter((id: unknown): id is string => typeof id === 'string')
    );
  for (const item of data.ui) {
    if (!validModule(item)) continue;
    const href = new URL('/' + item.file, host).href;
    result.set(item.family, () => load(href, item.integrity));
  }
  return result;
}

async function loadModule(href: string, integrity: string): Promise<unknown> {
  const response = await fetch(href, {
    mode: 'same-origin',
    integrity,
    redirect: 'error',
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) throw new Error('Game module unavailable');
  await response.arrayBuffer();
  return import(href);
}

export async function selectedGameModules(host: string): Promise<GameModules> {
  try {
    const url = new URL(host);
    if (url.protocol !== 'https:' || !url.pathname.startsWith('/assets/'))
      return new Map();
    const response = await fetch('/api/game-artifacts', {
      cache: 'no-store',
      mode: 'same-origin',
      redirect: 'error',
      signal: AbortSignal.timeout(1000),
    });
    if (response.ok)
      return modulesForHost(url, await response.json(), loadModule);
  } catch {}
  return new Map();
}
