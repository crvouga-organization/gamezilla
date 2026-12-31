import type { ObjectStore } from '@platform/object-store-shared/interface';

export type GameArtifact = {
  readonly family: string;
  readonly compatibility: string;
  readonly integrity: string;
  readonly file: string;
  readonly rules: readonly string[];
};
export type GameManifest = {
  readonly host: string;
  readonly ui: readonly GameArtifact[];
};
export type GameSelection = {
  readonly paused: readonly string[];
  readonly ui: readonly GameArtifact[];
};

export const SELECTION = 'selection.json';
export const EMPTY_SELECTION: GameSelection = { paused: [], ui: [] };
export const GAME_KEY =
  /^[a-z][a-z0-9-]{0,63}(?:@(?:0_legacy|[a-z0-9-]{1,40}))?$/;
const SCRIPT = /^assets\/[\w-]+-[\w-]{8,}\.js$/;

function isArtifact(item: unknown): item is GameArtifact {
  if (!item || typeof item !== 'object') return false;
  const { family, file, compatibility, integrity, rules } = Object.fromEntries(
    Object.entries(item)
  );
  return (
    typeof family === 'string' &&
    GAME_KEY.test(family) &&
    typeof file === 'string' &&
    SCRIPT.test(file) &&
    typeof compatibility === 'string' &&
    /^[0-9a-f]{64}$/.test(compatibility) &&
    typeof integrity === 'string' &&
    /^sha256-[a-zA-Z0-9+/]{43}=$/.test(integrity) &&
    Array.isArray(rules) &&
    rules.length > 0 &&
    rules.every((path) => typeof path === 'string' && SCRIPT.test(path))
  );
}

function gameArtifacts(parsed: unknown) {
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !('ui' in parsed) ||
    !Array.isArray(parsed.ui)
  )
    throw new Error('Missing game artifacts');
  const items: unknown[] = parsed.ui;
  if (
    !items.every(isArtifact) ||
    new Set(items.map((item) => item.family)).size !== items.length
  )
    throw new Error('Invalid game artifacts');
  return items;
}

export function parseGameManifest(parsed: unknown): GameManifest {
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !('host' in parsed) ||
    typeof parsed.host !== 'string' ||
    !SCRIPT.test(parsed.host)
  )
    throw new Error('Missing game module host');
  return { host: parsed.host, ui: gameArtifacts(parsed) };
}

export async function readGameSelection(store: Pick<ObjectStore, 'get'>) {
  const object = await store.get(SELECTION);
  if (!object) return { selection: EMPTY_SELECTION, etag: null };
  const parsed: unknown = await new Response(object.body).json();
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !('paused' in parsed) ||
    !Array.isArray(parsed.paused)
  )
    throw new Error('Invalid game selection');
  const paused: unknown[] = parsed.paused;
  if (
    !paused.every(
      (id): id is string => typeof id === 'string' && GAME_KEY.test(id)
    )
  )
    throw new Error('Invalid paused game');
  return {
    selection: { paused, ui: gameArtifacts(parsed) },
    etag: object.etag,
  };
}

export function compatibleChoices(
  manifest: GameManifest,
  selection: GameSelection
) {
  const ui = selection.ui.filter((item) =>
    manifest.ui.some(
      (current) =>
        current.family === item.family &&
        current.compatibility === item.compatibility &&
        current.file !== item.file
    )
  );
  return { host: manifest.host, ui, paused: selection.paused };
}
