import { assert } from '@platform/assert-shared/singleton';
import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { LayoutGridIcon } from '@platform/ui-client/icons';
import { useOptionalColorScheme } from '@platform/ui-client/theme-context';
import type { ColorScheme } from '@platform/ui-shared/colors-types';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import {
  Cards,
  Checkered,
  DiscsIcon,
  Fleet,
} from '@product/game-ui-client/game-tile/board-art';
import styles from '@product/game-ui-client/game-tile/game-tile.module.css';
import {
  CourtArtwork,
  Crates,
  Letters,
  Paths,
  TrailIcon,
  Walls,
} from '@product/game-ui-client/game-tile/puzzle-art';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  createSignal,
  Show,
  untrack,
  useContext,
} from 'solid-js';

import cardsImage from '../../assets/emblems/cards.webp';
import chessImage from '../../assets/emblems/chess.webp';
import courtImage from '../../assets/emblems/court.webp';
import cratesImage from '../../assets/emblems/crates.webp';
import discsImage from '../../assets/emblems/discs.webp';
import fleetImage from '../../assets/emblems/fleet.webp';
import lettersImage from '../../assets/emblems/letters.webp';
import pathsImage from '../../assets/emblems/paths.webp';
import trailsImage from '../../assets/emblems/trails.webp';
import wallsImage from '../../assets/emblems/walls.webp';

export type GameTileMotif =
  | 'checkered'
  | 'discs'
  | 'fleet'
  | 'cards'
  | 'walls'
  | 'letters'
  | 'crates'
  | 'paths'
  | 'court'
  | 'trails';

export const GAME_TILE_MOTIFS: readonly GameTileMotif[] = [
  'checkered',
  'discs',
  'fleet',
  'cards',
  'walls',
  'letters',
  'crates',
  'paths',
  'court',
  'trails',
];

export type GameTileSize = 'md' | 'lg' | 'xl' | 'hero' | 'cover';

const artByGame = new Map<string, GameTileMotif>([
  ['connect-four', 'discs'],
  ['battleship', 'fleet'],
  ['hearts', 'cards'],
  ['chess', 'checkered'],
  ['pong', 'court'],
  ['word-tiles', 'letters'],
  ['numberlink', 'paths'],
  ['light-cycles', 'trails'],
  ['sokoban', 'crates'],
  ['quoridor', 'walls'],
  ['quoridor-four', 'walls'],
  ['quoridor-hill', 'walls'],
  ['word-tiles-3', 'letters'],
  ['word-tiles-4', 'letters'],
  ['light-cycles-3', 'trails'],
  ['light-cycles-4', 'trails'],
]);
export function gameMotif(gameId: string) {
  return artByGame.get(gameId);
}

const emblems = {
  cards: cardsImage,
  checkered: chessImage,
  court: courtImage,
  crates: cratesImage,
  discs: discsImage,
  fleet: fleetImage,
  letters: lettersImage,
  paths: pathsImage,
  trails: trailsImage,
  walls: wallsImage,
} satisfies Record<GameTileMotif, string>;

const artwork = {
  checkered: Checkered,
  discs: DiscsIcon,
  fleet: Fleet,
  cards: Cards,
  walls: Walls,
  letters: Letters,
  crates: Crates,
  paths: Paths,
  court: CourtArtwork,
  trails: TrailIcon,
} satisfies Record<GameTileMotif, () => JSX.Element>;

export type GameTileProps = {
  motif: GameTileMotif | undefined;
  /** Defaults to `md`. */
  size?: GameTileSize | undefined;
  dataSet?: ComponentDataSet | undefined;
};

const PAINT_PROPERTIES = [
  'fill',
  'stroke',
  'stop-color',
  'flood-color',
  'lighting-color',
  'color',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
  'stroke-width',
] as const;

function isSvgElement(node: Element): node is SVGElement {
  return node instanceof SVGElement;
}

function resolveCssPaint(value: string): string {
  if (!value.includes('var(')) return value;
  const probe = document.createElement('span');
  probe.style.color = value;
  document.body.append(probe);
  const resolved = getComputedStyle(probe).color;
  probe.remove();
  return resolved !== '' ? resolved : value;
}

function paintedValue(
  original: string | null,
  computed: string
): string | undefined {
  if (original?.startsWith('url(') === true) return original;
  const candidate = computed !== '' ? computed : (original ?? '');
  if (candidate === '') return original ?? undefined;
  return resolveCssPaint(candidate);
}

function inlinePaint(source: SVGSVGElement, clone: SVGSVGElement): void {
  const sourceNodes = [source, ...source.querySelectorAll('*')];
  const cloneNodes = [clone, ...clone.querySelectorAll('*')];
  assert.ok(
    sourceNodes.length === cloneNodes.length,
    'painted SVG clone keeps the same node count'
  );
  for (const [index, sourceNode] of sourceNodes.entries()) {
    const cloneNode = cloneNodes[index];
    if (cloneNode === undefined || !isSvgElement(sourceNode)) continue;
    if (!isSvgElement(cloneNode)) continue;
    const computed = getComputedStyle(sourceNode);
    for (const property of PAINT_PROPERTIES) {
      const next = paintedValue(
        sourceNode.getAttribute(property),
        computed.getPropertyValue(property)
      );
      if (next !== undefined) cloneNode.setAttribute(property, next);
    }
  }
}

export function serializePaintedSvg(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true);
  assert.ok(
    clone instanceof SVGSVGElement,
    'painted SVG clone must stay an SVG element'
  );
  inlinePaint(svg, clone);
  if (!clone.hasAttribute('xmlns'))
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  return new XMLSerializer().serializeToString(clone);
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('game tile picture failed to load'));
    image.src = url;
  });
}

function encodePng(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob === null) {
        reject(new Error('game tile picture failed to encode'));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error('game tile picture has no address'));
      };
      reader.onerror = () =>
        reject(new Error('game tile picture failed to read'));
      reader.readAsDataURL(blob);
    }, 'image/png');
  });
}

async function rasterize(
  svg: SVGSVGElement,
  pixels: number
): Promise<HTMLImageElement> {
  const markup = serializePaintedSvg(svg);
  const drawing = await loadImage(
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
  );
  const canvas = document.createElement('canvas');
  canvas.width = pixels;
  canvas.height = pixels;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('game tile picture has no canvas');
  context.drawImage(drawing, 0, 0, pixels, pixels);
  return loadImage(await encodePng(canvas));
}

const PICTURE_PIXELS = [128, 256, 512, 1024] as const;
type PicturePixels = (typeof PICTURE_PIXELS)[number];

function picturePixels(cssPixels: number): PicturePixels {
  return PICTURE_PIXELS.find((pixels) => pixels >= cssPixels) ?? 1024;
}

type PictureKind = {
  readonly motif: string;
  readonly scheme: ColorScheme;
};

type PageArtwork = {
  readonly finished: Map<string, HTMLImageElement>;
  readonly drawing: Map<string, Promise<void>>;
};

const artworkByPage = new WeakMap<Document, PageArtwork>();

function pageArtwork(): PageArtwork {
  const existing = artworkByPage.get(document);
  if (existing !== undefined) return existing;
  const created: PageArtwork = { finished: new Map(), drawing: new Map() };
  artworkByPage.set(document, created);
  return created;
}

function pictureKey(kind: PictureKind, pixels: PicturePixels): string {
  return `${kind.motif}/${kind.scheme}/${pixels}`;
}

function finishedPicture(
  kind: PictureKind,
  atLeast: PicturePixels | 'largest'
): { readonly src: string; readonly sharp: boolean } | undefined {
  const { finished } = pageArtwork();
  let largest: string | undefined;
  for (const pixels of PICTURE_PIXELS) {
    const src = finished.get(pictureKey(kind, pixels))?.src;
    if (src === undefined) continue;
    if (atLeast !== 'largest' && pixels >= atLeast) return { src, sharp: true };
    largest = src;
  }
  return largest === undefined ? undefined : { src: largest, sharp: false };
}

function drawPicture(
  svg: SVGSVGElement,
  kind: PictureKind,
  pixels: PicturePixels
): Promise<void> {
  const { finished, drawing } = pageArtwork();
  const key = pictureKey(kind, pixels);
  const running = drawing.get(key);
  if (running !== undefined) return running;
  const job = rasterize(svg, pixels)
    .then((image) => {
      finished.set(key, image);
    })
    .finally(() => drawing.delete(key));
  drawing.set(key, job);
  return job;
}

type TilePictureArgs = {
  readonly motif: GameTileMotif;
  readonly sizeVaries: boolean;
  readonly box: () => HTMLElement | undefined;
  readonly art: () => SVGSVGElement | undefined;
};

function useAfterPaint(): (run: () => void) => () => void {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  return (run) => {
    if (timers !== undefined) return afterPaint(frame, timers, run);
    run();
    return () => undefined;
  };
}

function createTilePicture(args: TilePictureArgs) {
  const { motif, sizeVaries, box, art } = args;
  const scheme = useOptionalColorScheme();
  const whenPainted = useAfterPaint();
  const [pixels, setPixels] = createSignal(
    sizeVaries ? undefined : picturePixels(0)
  );
  const [finished, setFinished] = createSignal(0);
  const picture = createMemo(() => {
    finished();
    const colors = scheme?.();
    if (colors === undefined) return undefined;
    return finishedPicture({ motif, scheme: colors }, pixels() ?? 'largest');
  });
  const needsArt = createMemo<boolean>(
    (drawn) =>
      drawn === true ||
      picture() === undefined ||
      (pixels() !== undefined && picture()?.sharp === false)
  );
  createSteadyEffect(
    () => {
      const colors = scheme?.();
      if (colors === undefined || picture()?.sharp === true) return undefined;
      return { kind: { motif, scheme: colors }, pixels: pixels() };
    },
    (wanted) => {
      if (wanted === undefined) return undefined;
      let current = true;
      const run = (): void => {
        const width = box()?.getBoundingClientRect().width ?? 0;
        const svg = art();
        if (width <= 0) return;
        if (wanted.pixels === undefined) {
          setPixels(picturePixels(width));
          return;
        }
        if (svg === undefined) return;
        void drawPicture(svg, wanted.kind, wanted.pixels).then(
          () => {
            if (current) setFinished((count) => count + 1);
          },
          () => undefined
        );
      };
      const stop = whenPainted(run);
      return () => {
        current = false;
        stop();
      };
    }
  );
  return { src: () => picture()?.src, needsArt };
}

function TileArtwork(props: {
  readonly motif: GameTileMotif;
  readonly sizeVaries: boolean;
  readonly box: () => HTMLElement | undefined;
}): JSX.Element {
  let svg: SVGSVGElement | undefined;
  const picture = createTilePicture(
    untrack(() => ({
      motif: props.motif,
      sizeVaries: props.sizeVaries,
      box: props.box,
      art: () => svg,
    }))
  );
  return (
    <>
      <Show when={picture.needsArt()}>
        <svg
          ref={(node) => {
            svg = node;
          }}
          role="img"
          aria-hidden="true"
          viewBox="0 0 40 40"
          class={styles['art']}
        >
          <Show when={artwork[props.motif]} keyed>
            {(Draw) => <Draw />}
          </Show>
        </svg>
      </Show>
      <Show when={picture.src()}>
        {(src) => (
          <img
            alt=""
            class={styles['picture']}
            src={src()}
            width={40}
            height={40}
            decoding="sync"
            draggable="false"
          />
        )}
      </Show>
    </>
  );
}

/**
 * `GameTile` -- a game's small square picture, beside its name wherever a
 * game is picked: a miniature of its playing surface in that surface's own
 * colors, so a list of games reads at a glance. A rounded square; decorative
 * (the name beside it says which game), so hidden from assistive
 * technology. The registered game identifies its artwork.
 *
 * @example
 * ```tsx
 * <GameTile motif="discs" />
 * ```
 */
export function GameTile(props: GameTileProps): JSX.Element {
  return <GamePicture {...props} presentation="board" />;
}

/** A game’s painted piece for menu headings, search results and invitations. */
export function GameEmblem(props: GameTileProps): JSX.Element {
  return <GamePicture {...props} presentation="piece" />;
}

function GamePicture(
  props: GameTileProps & { presentation: 'board' | 'piece' }
): JSX.Element {
  const size = (): GameTileSize => props.size ?? 'md';
  let miniature: HTMLElement | undefined;
  return (
    <span
      class={styles['tile']}
      data-motif={props.motif ?? 'game'}
      data-size={size()}
      aria-hidden="true"
      {...dataAttrs({ component: 'GameTile', ...props.dataSet })}
    >
      <span
        class={styles['miniature']}
        ref={(node) => {
          miniature = node;
        }}
      >
        <Show
          when={props.motif}
          keyed
          fallback={
            <span class={styles['fallback']}>
              <LayoutGridIcon size="lg" color="icon" />
            </span>
          }
        >
          {(motif) => (
            <Show
              when={props.presentation === 'piece'}
              fallback={
                <TileArtwork
                  motif={motif}
                  sizeVaries={size() === 'cover'}
                  box={() => miniature}
                />
              }
            >
              <img
                class={styles['emblem']}
                src={emblems[motif]}
                alt=""
                decoding="sync"
                width={192}
                height={192}
              />
            </Show>
          )}
        </Show>
      </span>
    </span>
  );
}

/**
 * `GameTitleLockup` -- a game's name with its `GameTile` before it, for the
 * title that opens the game's own menu. Lives inside the heading, so the
 * heading still reads as the game's name alone (the tile is decorative).
 */
export function GameTitleLockup(props: {
  /** A `GameTile` (`size="lg"` beside a screen title). */
  tile: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  return (
    <span
      class={styles['lockup']}
      {...dataAttrs({ component: 'GameTitleLockup' })}
    >
      {props.tile}
      <span class={styles['lockupName']}>{props.children}</span>
    </span>
  );
}

export const CurrentGame = createContext<Accessor<string> | null>(null);
export function useGameMotif() {
  const game = useContext(CurrentGame);
  return () => (game ? gameMotif(game()) : undefined);
}
