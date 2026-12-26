import { assert } from '@platform/assert-shared/singleton';
import { Gamepad2Icon } from '@platform/ui-client/icons';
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
  createSignal,
  onCleanup,
  onSettled,
  Show,
  useContext,
} from 'solid-js';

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

function TileArtwork(props: { readonly motif: GameTileMotif }): JSX.Element {
  const [picture, setPicture] = createSignal<string>();
  let svg: SVGSVGElement | undefined;
  const cachePicture = (): void => {
    const node = svg;
    if (node === undefined) return;
    void rasterizePaintedSvg(node).then(
      (next) => {
        if (next !== undefined) setPicture(next);
      },
      () => undefined
    );
  };
  onSettled(cachePicture);
  if (typeof MutationObserver !== 'undefined') {
    const observer = new MutationObserver(cachePicture);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    onCleanup(() => observer.disconnect());
  }
  return (
    <>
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
      <Show when={picture()}>
        {(src) => (
          <img
            alt=""
            class={styles['picture']}
            src={src()}
            width={40}
            height={40}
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
  const size = (): GameTileSize => props.size ?? 'md';
  return (
    <span
      class={styles['tile']}
      data-motif={props.motif ?? 'game'}
      data-size={size()}
      aria-hidden="true"
      {...dataAttrs({ component: 'GameTile', ...props.dataSet })}
    >
      <span class={styles['miniature']}>
        <Show
          when={props.motif}
          keyed
          fallback={
            <span class={styles['fallback']}>
              <Gamepad2Icon size="lg" color="icon" />
            </span>
          }
        >
          {(motif) => <TileArtwork motif={motif} />}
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

async function rasterizePaintedSvg(
  svg: SVGSVGElement
): Promise<string | undefined> {
  const box = svg.getBoundingClientRect();
  const cssWidth = Math.max(1, Math.round(box.width));
  const cssHeight = Math.max(1, Math.round(box.height));
  if (box.width <= 0 || box.height <= 0) return undefined;
  const markup = serializePaintedSvg(svg);
  const image = await loadImage(
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
  );
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(cssWidth, 128);
  canvas.height = Math.max(cssHeight, 128);
  const context = canvas.getContext('2d');
  if (context === null) return undefined;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}
