// @io-wall-ok environment process
import { createHash } from 'node:crypto';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import {
  GAME_KEY,
  type GameSelection,
  parseGameManifest,
  readGameSelection,
  SELECTION,
} from '../src/game-selection';
import { retainedAssetStore } from '../src/retained-asset-store';

const digest = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
const json = 'application/json';
export async function retainGameManifest(
  store: ObjectStore,
  bytes: Uint8Array
) {
  const parsed = parseGameManifest(JSON.parse(new TextDecoder().decode(bytes)));
  if (!parsed.ui.length) throw new Error('No game modules were built');
  const id = digest(bytes);
  const key = 'manifests/' + id + '.json';
  if (!(await store.head(key))) await store.put(key, bytes, json, null);
  return id;
}

async function selectedUi(
  store: ObjectStore,
  assets: ObjectStore,
  manifest: string,
  game: string
) {
  if (!/^[0-9a-f]{64}$/.test(manifest))
    throw new Error('Expected a game manifest SHA-256');
  const object = await store.get('manifests/' + manifest + '.json');
  if (!object) throw new Error('Unknown game manifest');
  const bytes = await new Response(object.body).bytes();
  if (digest(bytes) !== manifest) throw new Error('Wrong game manifest digest');
  const { ui } = parseGameManifest(JSON.parse(new TextDecoder().decode(bytes)));
  const chosen = ui.find((item) => item.family === game);
  if (!chosen) throw new Error('Game is not in manifest');
  const script = await assets.get(chosen.file.slice('assets/'.length));
  if (!script) throw new Error('Missing retained game module');
  const hash = createHash('sha256')
    .update(await new Response(script.body).bytes())
    .digest('base64');
  if (chosen.integrity !== 'sha256-' + hash)
    throw new Error('Wrong game module digest');
  return chosen;
}

type Change = { action: string; game: string; manifest: string };
async function changed(
  store: ObjectStore,
  assets: ObjectStore,
  current: GameSelection,
  { action, game, manifest }: Change
): Promise<GameSelection> {
  if (!GAME_KEY.test(game)) throw new Error('Invalid game ID');
  const paused = new Set(current.paused);
  const ui = current.ui.filter((item) => item.family !== game);
  switch (action) {
    case 'pause':
      paused.add(game);
      break;
    case 'resume':
      paused.delete(game);
      break;
    case 'select-ui':
      return {
        ...current,
        ui: [...ui, await selectedUi(store, assets, manifest, game)],
      };
    case 'bundled-ui':
      return { ...current, ui };
    default:
      throw new Error('Unknown game release operation');
  }
  return { ...current, paused: [...paused].sort() };
}

export async function publishGameRelease(
  store: ObjectStore,
  assets: ObjectStore,
  change: Change
) {
  const { selection, etag } = await readGameSelection(store);
  if (etag === undefined)
    throw new Error('Missing game selection precondition');
  const next = await changed(store, assets, selection, change);
  const bytes = new TextEncoder().encode(JSON.stringify(next));
  const id = digest(bytes);
  const key = 'selections/' + id + '.json';
  if (!(await store.head(key))) await store.put(key, bytes, json, null);
  await store.put(SELECTION, bytes, json, etag);
  return id;
}

if (import.meta.main) {
  const http = createGlobalHttpClient();
  const store = await retainedAssetStore(process.env, http, 1, 'game-releases');
  const assets = await retainedAssetStore(
    process.env,
    http,
    1,
    'supported-assets'
  );
  if (!store || !assets) throw new Error('Missing release storage');
  const [action = '', game = '', manifest = ''] = process.argv.slice(2);
  const id = await publishGameRelease(store, assets, {
    action,
    game,
    manifest,
  });
  process.stdout.write('Published game selection ' + id + '\n');
}
