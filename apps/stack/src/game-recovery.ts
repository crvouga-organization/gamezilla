import { wallClock } from '@platform/clock-shared/wall';
import { wallTimeoutSignal } from '@platform/clock-shared/wall-timers';
import { globalHttpFetch } from '@platform/http-client-shared/global';
import { setPausedGames } from '@platform/turn-game-shared/game-capabilities';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import {
  compatibleChoices,
  EMPTY_SELECTION,
  type GameSelection,
  parseGameManifest,
  readGameSelection,
} from './game-selection';
import { retainedAssetStore } from './retained-asset-store';

const state: {
  selection: GameSelection;
  until: number;
  pending?: Promise<void>;
} = { selection: EMPTY_SELECTION, until: 0 };

async function update(env: ApiWorkerEnv) {
  const store = await retainedAssetStore(
    env,
    {fetch(input, init) { const deadline = wallTimeoutSignal(900); return globalHttpFetch(input,{...init,signal:init?.signal ? AbortSignal.any([init.signal,deadline]) : deadline}); }},
    1,
    'game-releases'
  );
  if (!store) return;
  const { selection } = await readGameSelection(store);
  state.selection = selection;
  setPausedGames(selection.paused);
}

export async function refreshGameSelection(env: ApiWorkerEnv) {
  if (!env.S3_BUCKET || wallClock.now() < state.until) return;
  state.pending ??= update(env)
    .catch(() => undefined)
    .finally(() => {
      state.until = wallClock.now() + 30000;
      delete state.pending;
    });
  await state.pending;
}

export async function gameSelectionResponse(
  request: Request,
  env: ApiWorkerEnv
) {
  const headers = { 'Cache-Control': 'no-store' };
  if (request.method !== 'GET')
    return new Response(null, { status: 405, headers });
  await refreshGameSelection(env);
  if (
    !env.ASSETS ||
    (!state.selection.ui.length && !state.selection.paused.length)
  )
    return new Response(null, { status: 204, headers });
  try {
    const asset = await env.ASSETS.fetch(
      new Request(new URL('/game-artifacts.json', request.url))
    );
    const manifest = parseGameManifest(await asset.json());
    return Response.json(compatibleChoices(manifest, state.selection), {
      headers,
    });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
