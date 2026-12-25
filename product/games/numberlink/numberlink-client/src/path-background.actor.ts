import {
  type ActorDefinition,
  actorEntry,
  openActor,
} from '@platform/actor-shared/actor';
import {
  type Background,
  type BackgroundPainter,
  createPathBackgroundRenderer,
} from '@product/game-board-ui-client/paths/background';

function dimension(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= 4096
  );
}

function paths(value: unknown) {
  return (
    Array.isArray(value) &&
    value.length <= 400 &&
    value.every(
      (path: unknown) =>
        !!path &&
        typeof path === 'object' &&
        'pairId' in path &&
        typeof path.pairId === 'string' &&
        'cells' in path &&
        Array.isArray(path.cells) &&
        path.cells.length <= 400 &&
        path.cells.every(
          (cell: unknown) =>
            !!cell &&
            typeof cell === 'object' &&
            'x' in cell &&
            Number.isFinite(cell.x) &&
            'y' in cell &&
            Number.isFinite(cell.y)
        )
    )
  );
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object';
}

function palette(value: unknown) {
  return (
    record(value) &&
    typeof value['text'] === 'string' &&
    typeof value['canvas'] === 'string' &&
    value['tones'] instanceof Map
  );
}

function frame(value: unknown) {
  return (
    record(value) &&
    typeof value['pairId'] === 'string' &&
    value['styles'] instanceof Map &&
    value['connected'] instanceof Set &&
    typeof value['showSevered'] === 'boolean' &&
    paths(value['paths']) &&
    paths(value['severed']) &&
    Array.isArray(value['active']) &&
    value['active'].length === 0
  );
}

function input(value: unknown): value is Background {
  return (
    record(value) &&
    dimension(value['width']) &&
    dimension(value['height']) &&
    dimension(value['columns']) &&
    dimension(value['rows']) &&
    palette(value['palette']) &&
    frame(value['frame'])
  );
}

export const backgroundActor: ActorDefinition<Background, ImageBitmap> = {
  name: 'path-background',
  input,
  output: (value): value is ImageBitmap => value instanceof ImageBitmap,
  transferOutput: (bitmap) => [bitmap],
  create: () => createPathBackgroundRenderer(),
};

export function openBackgroundPainter(): BackgroundPainter | null {
  if (
    typeof OffscreenCanvas === 'undefined' ||
    typeof ImageBitmap === 'undefined' ||
    typeof OffscreenCanvas.prototype.transferToImageBitmap !== 'function'
  )
    return null;
  try {
    const actor = openActor(backgroundActor);
    if (actor.remote) return actor;
    actor.stop();
  } catch {
    return null;
  }
  return null;
}

export default actorEntry(backgroundActor);
