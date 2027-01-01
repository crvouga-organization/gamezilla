import { t } from '@lingui/core/macro';
import { SvgFinish } from '@platform/ui-client/create-icon';
import { SwapText } from '@platform/ui-client/text';
import {
  CycleHull,
  TRAIL_PALETTE,
  TrailPattern,
} from '@product/game-ui-client/game-tile/puzzle-art';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import overlayStyles from './arena-overlay.module.css';
import {
  glideTip,
  headingRotation,
  headTransform,
  type TrailShape,
} from './geometry';
import styles from './trail-arena.module.css';
import type {
  TrailCourse,
  TrailCrash,
  TrailOverlay,
  TrailPortal,
  TrailRider,
  TrailRiderIndex,
  TrailSpeedPad,
} from './types';

function trailPatternId(arenaId: string, index: TrailRiderIndex) {
  return `${arenaId}-rider-${index}`;
}

/** Defines the grid and rider trail fills under IDs scoped to this arena. */
export function ArenaPatterns(props: {
  arenaId: string;
  indices: readonly TrailRiderIndex[];
}): JSX.Element {
  return (
    <defs>
      <TrailMaterial id={props.arenaId} />
      <pattern
        id={`${props.arenaId}-cells`}
        width="1"
        height="1"
        patternUnits="userSpaceOnUse"
      >
        <circle class={styles['gridDot']} cx="0.5" cy="0.5" r="0.065" />
      </pattern>
      <pattern
        id={`${props.arenaId}-grid`}
        width="4"
        height="4"
        patternUnits="userSpaceOnUse"
      >
        <rect width="4" height="4" fill={`url(#${props.arenaId}-cells)`} />
        <path class={styles['datum']} d="M0 4V0H4" />
      </pattern>
      <For each={props.indices}>
        {(index) => (
          <TrailPattern
            id={trailPatternId(props.arenaId, index)}
            index={index}
          />
        )}
      </For>
    </defs>
  );
}

/** A rider's whole trail as one path; its geometry string is memoised so an unchanged trail never touches the DOM. */
export function TrailPath(props: {
  arenaId: string;
  index: TrailRiderIndex;
  shape: () => TrailShape | undefined;
  testId: string;
}): JSX.Element {
  const d = createMemo(() => props.shape()?.d ?? '');
  const count = createMemo(() => props.shape()?.count ?? 0);
  return (
    <path
      class={styles['trail']}
      style={{ '--rider-color': TRAIL_PALETTE.riders[props.index] }}
      data-rider={props.index}
      data-testid={`${props.testId}-trail-${props.index}`}
      data-trail-count={count()}
      fill={`url(#${trailPatternId(props.arenaId, props.index)})`}
      d={d() === '' ? undefined : d()}
    />
  );
}

/** Leading glide segment extending a rider's trail between path updates. */
export function TrailTip(props: {
  arenaId: string;
  rider: TrailRider;
}): JSX.Element {
  const tip = createMemo(() => glideTip(props.rider));
  return (
    <Show when={tip() !== undefined}>
      <rect
        class={styles['trail']}
        style={{ '--rider-color': TRAIL_PALETTE.riders[props.rider.index] }}
        data-rider={props.rider.index}
        fill={`url(#${trailPatternId(props.arenaId, props.rider.index)})`}
        x={tip()?.x}
        y={tip()?.y}
        width={tip()?.width}
        height={tip()?.height}
      />
    </Show>
  );
}

function RiderChassis(props: { rider: TrailRider }): JSX.Element {
  return (
    <Show
      when={props.rider.alive}
      fallback={<circle class={styles['disc']} r="1" />}
    >
      <g transform={`rotate(${headingRotation(props.rider.heading)})`}>
        <CycleHull index={props.rider.index} />
      </g>
    </Show>
  );
}

function FollowTarget(): JSX.Element {
  return (
    <>
      <rect
        class={styles['hitArea']}
        data-hit-area=""
        x="-1.58"
        y="-1.58"
        width="3.16"
        height="3.16"
      />
      <path
        class={styles['focusBrackets']}
        d="M-1.58-.96v-.62h.62 M.96-1.58h.62v.62 M1.58.96v.62H.96 M-.96 1.58h-.62V.96"
      />
    </>
  );
}

function sameRiderCell(a: TrailRider, b: TrailRider) {
  return (
    a.index === b.index &&
    a.x === b.x &&
    a.y === b.y &&
    a.heading === b.heading &&
    a.next === b.next &&
    a.alive === b.alive &&
    a.controlSlot === b.controlSlot &&
    a.label === b.label &&
    a.mark === b.mark
  );
}

type HeadProps = {
  visible: boolean;
  focused: boolean;
  bracketScale: number;
  toggle: ((index: TrailRiderIndex) => void) | undefined;
  rider: TrailRider;
  trailCount: number;
  /** How much larger than a cell's measure the head is drawn (a phone's small cells). */
  scale?: number | undefined;
  testId: string;
};

/** Draws a rider at its current cell and offers a follow control when toggle is supplied. */
export function RiderHead(props: HeadProps): JSX.Element {
  const rider = createMemo(() => props.rider, { equals: sameRiderCell });
  return (
    <g
      class={styles['head']}
      display={props.visible ? undefined : 'none'}
      role={props.toggle ? 'button' : undefined}
      tabindex={props.toggle ? 0 : undefined}
      aria-label={props.toggle ? t`Follow ${rider().label}` : undefined}
      aria-pressed={
        props.toggle ? (props.focused ? 'true' : 'false') : undefined
      }
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        if (!event.repeat) props.toggle?.(rider().index);
      }}
      onClick={(event) => {
        if (event.detail === 0) props.toggle?.(rider().index);
      }}
      style={{ '--rider-color': TRAIL_PALETTE.riders[rider().index] }}
      data-rider={rider().index}
      data-testid={`${props.testId}-rider-${rider().index}`}
      data-x={rider().x}
      data-y={rider().y}
      data-heading={rider().heading}
      data-next={rider().next ?? rider().heading}
      data-alive={String(rider().alive)}
      data-controlled={String(rider().controlSlot !== null)}
      data-mark={rider().mark}
      data-trail-count={props.trailCount}
      data-scale={props.scale ?? 1}
      transform={headTransform(props.rider, props.scale ?? 1)}
    >
      <title>{rider().label}</title>
      <Show when={props.toggle}>
        <g transform={`scale(${props.bracketScale})`}>
          <FollowTarget />
        </g>
      </Show>
      <Show when={rider().controlSlot !== null}>
        <circle class={styles['ring']} r="1.45" />
      </Show>
      <RiderChassis rider={rider()} />
      <PreviewTurn rider={rider()} />
      <text class={styles['mark']} dy="0.07" font-size="1.3">
        {rider().mark}
      </text>
    </g>
  );
}

function PreviewTurn(props: { rider: TrailRider }) {
  return (
    <Show
      when={
        props.rider.alive &&
        props.rider.next !== undefined &&
        props.rider.next !== props.rider.heading
      }
    >
      <path
        class={styles['next']}
        data-turn-preview={props.rider.next}
        d="M-.78 -1.52L0 -2.26L.78 -1.52L.54 -1.26L0 -1.75L-.54 -1.26Z"
        transform={`rotate(${headingRotation(props.rider.next ?? props.rider.heading)})`}
      />
    </Show>
  );
}

const CRASH_BADGE_OFFSET = 1.05;

/**
 * Where a rider crashed: a small red diamond with a cross at the head's
 * upper right, drawn above every head. It never covers the rider's letter,
 * so who crashed still reads in a dense field of trails.
 */
export function CrashMarker(props: {
  crash: TrailCrash;
  scale?: number | undefined;
  testId: string;
}): JSX.Element {
  const scale = () => props.scale ?? 1;
  const offset = () => CRASH_BADGE_OFFSET * scale();
  return (
    <g
      class={styles['crash']}
      data-rider={props.crash.index}
      data-testid={`${props.testId}-crash-${props.crash.index}`}
      data-x={props.crash.x}
      data-y={props.crash.y}
      data-offset={offset()}
      transform={`translate(${props.crash.x + 0.5 + offset()} ${props.crash.y + 0.5 - offset()}) scale(${scale()})`}
    >
      <path class={styles['crashBadge']} d="M0 -0.74L0.74 0L0 0.74L-0.74 0Z" />
      <path
        class={styles['crashCross']}
        d="M-0.24 -0.24L0.24 0.24M0.24 -0.24L-0.24 0.24"
      />
      <g transform={`translate(${-CRASH_BADGE_OFFSET} ${CRASH_BADGE_OFFSET})`}>
        <circle class={styles['impact']} r="0.85" />
        <path
          class={styles['shards']}
          d="M.3 -1.1l.4 -.6 -.1 .7Z M1 -.4l.6 -.3 -.4 .5Z M.85 .65l.6 .3 -.5 .1Z M.2 1l.2 .8 -.4 -.5Z M-.75 .85l-.35 .6 -.1 -.45Z M-1.2 .1l-.6 .25 .3 -.5Z M-.9 -.75l-.45 -.65 .6 .35Z"
        />
        <path
          class={styles['sparks']}
          d="M0 -1v-1.2M1 0h1.1M0 1v1.2M-1 0h-1.1M.8 .8l.83 .83M-.8 -.8l-.83 -.83M-.8 .8l-.83 .83M.8 -.8l.83 -.83"
        />
      </g>
    </g>
  );
}

/** The centred banner, inside a live region that stays mounted so each change is announced. */
export function ArenaOverlay(props: {
  overlay: TrailOverlay | undefined;
  testId: string;
}): JSX.Element {
  return (
    <div
      class={overlayStyles['overlay']}
      role="status"
      aria-live="polite"
      data-testid={`${props.testId}-overlay`}
      data-open={String(props.overlay !== undefined)}
    >
      <Show when={props.overlay}>
        {(overlay) => (
          <div class={overlayStyles['banner']}>
            <span class={overlayStyles['title']}>
              <SwapText>{overlay().title}</SwapText>
            </span>
            <Show when={overlay().detail}>
              {(detail) => (
                <span class={overlayStyles['detail']}>
                  <SwapText>{detail()}</SwapText>
                </span>
              )}
            </Show>
          </div>
        )}
      </Show>
    </div>
  );
}

const FLAT = { kind: 'linear', x2: '0%', y2: '100%' } as const;

function TrailMaterial(props: { id: string }): JSX.Element {
  return (
    <>
      <SvgFinish
        id={`${props.id}-deck`}
        tone={TRAIL_PALETTE.deck}
        shape={FLAT}
        stops={[{ at: 0, role: 'tone' }]}
      />
      <SvgFinish
        id={`${props.id}-rim`}
        tone={TRAIL_PALETTE.rim}
        shape={FLAT}
        stops={[{ at: 0, role: 'tone' }]}
      />
    </>
  );
}

function Gate(props: { transform: string; length: number }) {
  return (
    <g transform={props.transform} class={styles['gate']} data-gate="">
      <path d={`M0 .35V0H${props.length}v.35`} />
      <path
        transform={`translate(${props.length / 2} 0)`}
        d="M-1.45 -.32l.45 -.45 .45 .45M.55 -.32l.45 -.45 .45 .45"
      />
    </g>
  );
}

function PortalPad(props: {
  id: 'A' | 'B';
  x: number;
  y: number;
}): JSX.Element {
  return (
    <g
      class={styles['portal']}
      data-portal={props.id}
      transform={`translate(${props.x + 0.5} ${props.y + 0.5})`}
    >
      <circle class={styles['portalHalo']} r="0.92" />
      <circle class={styles['portalRing']} r="0.68" />
      <circle class={styles['portalCore']} r="0.44" />
      <text class={styles['portalMark']} dy="0.06" font-size="0.62">
        {props.id}
      </text>
    </g>
  );
}

function PortalMarkers(props: {
  portals: readonly TrailPortal[] | undefined;
}): JSX.Element {
  return (
    <Show when={props.portals && props.portals.length > 0}>
      <For each={props.portals}>
        {(pair) => (
          <>
            <PortalPad id={pair.id} x={pair.a.x} y={pair.a.y} />
            <PortalPad id={pair.id} x={pair.b.x} y={pair.b.y} />
          </>
        )}
      </For>
    </Show>
  );
}

function speedPadCells(pad: TrailSpeedPad) {
  const cells: { x: number; y: number }[] = [];
  for (let y = pad.y; y < pad.y + pad.height; y++)
    for (let x = pad.x; x < pad.x + pad.width; x++) cells.push({ x, y });
  return cells;
}

function SpeedPadStrip(props: { pad: TrailSpeedPad }): JSX.Element {
  const angle = () => headingRotation(props.pad.heading);
  return (
    <g class={styles['speedPad']} data-speed-pad={props.pad.heading}>
      <rect
        class={styles['speedLane']}
        x={props.pad.x + 0.08}
        y={props.pad.y + 0.08}
        width={props.pad.width - 0.16}
        height={props.pad.height - 0.16}
        rx="0.28"
      />
      <For each={speedPadCells(props.pad)}>
        {(cell) => (
          <path
            class={styles['speedChevron']}
            d="M-.26 .22L0 -.12L.26 .22 M-.26 -.04L0 -.38L.26 -.04"
            transform={`translate(${cell.x + 0.5} ${cell.y + 0.5}) rotate(${angle()})`}
          />
        )}
      </For>
    </g>
  );
}

function SpeedPadMarkers(props: {
  pads: readonly TrailSpeedPad[] | undefined;
}): JSX.Element {
  return (
    <Show when={props.pads && props.pads.length > 0}>
      <For each={props.pads}>{(pad) => <SpeedPadStrip pad={pad} />}</For>
    </Show>
  );
}

function TorusRails(props: {
  width: number;
  height: number;
  torus: boolean | undefined;
}): JSX.Element {
  return (
    <Show when={props.torus}>
      <g class={styles['torus']} data-torus="">
        <rect
          class={styles['torusEdge']}
          x="0.06"
          y="0.06"
          width={props.width - 0.12}
          height={props.height - 0.12}
          rx="0.4"
        />
        <Gate transform={`translate(${props.width / 2 - 3} 0)`} length={6} />
        <Gate
          transform={`translate(${props.width / 2 - 3} ${props.height}) scale(1 -1)`}
          length={6}
        />
        <Gate
          transform={`translate(0 ${props.height / 2 - 3}) rotate(90) scale(1 -1)`}
          length={6}
        />
        <Gate
          transform={`translate(${props.width} ${props.height / 2 - 3}) rotate(90)`}
          length={6}
        />
      </g>
    </Show>
  );
}

/** Draws the configured barriers, speed pads, warp portals, edge gates and torus rails in board coordinates. */
export function CourseMarkers(props: { arenaId: string; board: TrailCourse }) {
  const id = () => `${props.arenaId}-barrier`;
  return (
    <>
      <SpeedPadMarkers pads={props.board.speedPads} />
      <Show when={props.board.barriers}>
        {(blocks) => (
          <>
            <BarrierPattern id={id()} />
            <For each={blocks()}>
              {(block) => (
                <rect
                  data-barrier=""
                  x={block.x}
                  y={block.y}
                  width={block.width}
                  height={block.height}
                  rx=".23"
                  fill={`url(#${id()})`}
                  class={styles['barrier']}
                />
              )}
            </For>
          </>
        )}
      </Show>
      <PortalMarkers portals={props.board.portals} />
      <Show when={props.board.gates}>
        {(g) => (
          <>
            <Gate
              transform={`translate(${g().column} 0)`}
              length={g().length}
            />
            <Gate
              transform={`translate(${g().column} ${props.board.height}) scale(1 -1)`}
              length={g().length}
            />
            <Gate
              transform={`translate(0 ${g().row}) rotate(90) scale(1 -1)`}
              length={g().length}
            />
            <Gate
              transform={`translate(${props.board.width} ${g().row}) rotate(90)`}
              length={g().length}
            />
          </>
        )}
      </Show>
      <TorusRails
        width={props.board.width}
        height={props.board.height}
        torus={props.board.torus}
      />
    </>
  );
}

/** Draws the shrinking storm hazard perimeter and upcoming warning border. */
export function StormOverlay(props: {
  arenaId: string;
  board: TrailCourse;
}): JSX.Element {
  const patternId = () => `${props.arenaId}-storm`;
  return (
    <Show when={props.board.storm}>
      {(storm) => (
        <g
          class={styles['storm']}
          data-storm-inset={storm().inset}
          data-storm-warning={String(storm().warning)}
        >
          <defs>
            <pattern
              id={patternId()}
              width="1.4"
              height="1.4"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(-45)"
            >
              <rect width="1.4" height="1.4" class={styles['stormFill']} />
              <rect width="0.45" height="1.4" class={styles['stormStripe']} />
            </pattern>
          </defs>
          <Show when={storm().inset > 0}>
            <path
              class={styles['stormBand']}
              fill={`url(#${patternId()})`}
              fill-rule="evenodd"
              d={`M0 0H${props.board.width}V${props.board.height}H0Z M${storm().inset} ${storm().inset}H${props.board.width - storm().inset}V${props.board.height - storm().inset}H${storm().inset}Z`}
            />
            <rect
              class={styles['stormBorder']}
              x={storm().inset}
              y={storm().inset}
              width={props.board.width - 2 * storm().inset}
              height={props.board.height - 2 * storm().inset}
              rx="0.2"
            />
          </Show>
          <Show when={storm().inset < storm().maxInset}>
            <rect
              class={
                storm().warning
                  ? styles['stormWarningActive']
                  : styles['stormWarning']
              }
              x={storm().inset + 1}
              y={storm().inset + 1}
              width={props.board.width - 2 * (storm().inset + 1)}
              height={props.board.height - 2 * (storm().inset + 1)}
              rx="0.2"
            />
          </Show>
        </g>
      )}
    </Show>
  );
}

function BarrierPattern(props: { id: string }) {
  return (
    <defs>
      <pattern
        id={props.id}
        width="1.2"
        height="1.2"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(45)"
      >
        <rect width="1.2" height="1.2" fill={TRAIL_PALETTE.rim} />
        <rect
          width=".38"
          height="1.2"
          fill="var(--ui-color-game-light-cycles-muted)"
          opacity=".47"
        />
      </pattern>
    </defs>
  );
}
