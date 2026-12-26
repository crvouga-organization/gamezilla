import { t } from '@lingui/core/macro';
import { assert } from '@platform/assert-shared/singleton';
import { VisuallyHidden } from '@platform/ui-client/visually-hidden';
import { dataAttrs } from '@platform/ui-shared/component-id';
import { CycleHull } from '@product/game-ui-client/game-tile/puzzle-art';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, createUniqueId, For, Show } from 'solid-js';
import {
  ArenaSurface,
  type ArenaSurfaceRider,
  controlledSlots,
  trailArenaInput,
} from '../trail-arena-input';
import { ArcadeMarkers, DriveControls, Radar } from './arcade';
import {
  FOLLOW_ZOOM,
  followAxis,
  glideTrailCells,
  headingRotation,
  type TrailShape,
  trailShapes,
  withoutGlidingHeads,
} from './geometry';
import {
  ArenaOverlay,
  ArenaPatterns,
  CourseMarkers,
  CrashMarker,
  RiderHead,
  StormOverlay,
  TrailPath,
  TrailTip,
} from './parts';
import styles from './trail-arena.module.css';
import {
  TRAIL_RIDER_INDICES,
  type TrailArenaProps,
  type TrailCourse,
  type TrailHeading,
  type TrailRider,
  type TrailRiderIndex,
} from './types';

export type { TrailArenaProps, TrailOverlay, TrailRider } from './types';

const WALL_ROOM = 0.3;

export const LARGE_HEAD_SCALE = 1.4;

function groundRoom(board: TrailArenaProps): number {
  const scale = board.heads === 'large' ? LARGE_HEAD_SCALE : 1;
  return Math.round((1.6 * scale - 0.4) * 100) / 100;
}

function wallRoom(board: TrailArenaProps) {
  return Math.round((groundRoom(board) + WALL_ROOM) * 100) / 100;
}

function arenaShape(width: number, height: number, room: number) {
  const totalHeight = height + 2 * room;
  assert.positive(totalHeight, 'trail arena total height must be positive');
  return {
    '--arena-fit': String((width + 2 * room) / totalHeight),
  } satisfies JSX.CSSProperties;
}

function sameSurfaceRiders(
  a: readonly ArenaSurfaceRider[],
  b: readonly ArenaSurfaceRider[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (
      left?.index !== right?.index ||
      left?.label !== right?.label ||
      left?.alive !== right?.alive ||
      left?.controlSlot !== right?.controlSlot
    )
      return false;
  }
  return true;
}

function createSurfaceRiders(
  riders: () => readonly TrailRider[]
): () => readonly ArenaSurfaceRider[] {
  return createMemo(
    () =>
      riders().map(({ index, label, alive, controlSlot }) => ({
        index,
        label,
        alive,
        controlSlot,
      })),
    { equals: sameSurfaceRiders }
  );
}

/**
 * A grid arena of light trails. Coordinates are cells: the viewBox is fixed
 * by the grid size, so resizing scales the drawing and never moves a cell.
 * Each rider index has its own colour token and its own trail pattern;
 * every trail is one merged path, so the cost follows the riders, not the cells.
 */
export function TrailArena(props: TrailArenaProps): JSX.Element {
  const arenaId = `trail-arena-${createUniqueId()}`;
  const follow = riderCamera(props);
  const origin = followOrigin(props, follow);
  const input = trailArenaInput(props, {
    followed: () => follow.rider()?.index,
    select: follow.select,
  });
  const surfaceRiders = createSurfaceRiders(() => props.riders);
  const interactive = () => props.enabled && controlledSlots(props) > 0;
  return (
    <ArenaSurface
      enabled={props.enabled}
      riders={surfaceRiders()}
      onDirection={props.onDirection}
      class={styles['arena']}
      data-game-surface="light-cycles"
      style={arenaShape(props.width, props.height, wallRoom(props))}
      data-interactive={String(interactive())}
      data-dimmed={String(props.dimmed === true)}
      data-shared={controlledSlots(props) > 1 ? '' : undefined}
      data-round={props.round}
      data-follow={follow.rider()?.index ?? 'arena'}
      data-width={props.width}
      data-height={props.height}
      data-rider-count={props.riders.length}
      data-board-sizing="width"
      data-board-fits="itself"
      data-board-drawing
      {...dataAttrs({ component: 'TrailArena', testid: props.testId })}
      role="application"
      aria-label={props.label}
      aria-describedby={
        props.round === undefined
          ? props.instructionsId
          : `${props.instructionsId} ${arenaId}-help`
      }
      tabindex={interactive() || props.round !== undefined ? 0 : -1}
      onKeyDown={input.keyDown}
      onPointerDown={input.pointerDown}
      onPointerMove={input.pointerMove}
      onPointerUp={input.pointerUp}
      onPointerCancel={input.pointerUp}
      onLostPointerCapture={input.pointerUp}
      onBlur={input.clear}
    >
      <Drawing
        board={props}
        arenaId={arenaId}
        follow={follow}
        input={input}
        origin={origin}
      />
    </ArenaSurface>
  );
}

function Drawing(props: {
  board: TrailArenaProps;
  arenaId: string;
  follow: RiderCamera;
  input: ReturnType<typeof trailArenaInput>;
  origin: ReturnType<typeof followOrigin>;
}) {
  return (
    <>
      <svg
        class={styles['drawing']}
        data-testid={`${props.board.testId}-drawing`}
        data-pannable={props.origin() ? '' : undefined}
        viewBox={arenaBox(props.board)}
        preserveAspectRatio="xMidYMid meet"
        aria-hidden={props.board.round === undefined ? 'true' : undefined}
      >
        <g
          data-follow-field={props.origin() ? '' : undefined}
          class={
            props.origin()?.jump === false
              ? styles['followingField']
              : undefined
          }
          style={{ transform: props.origin()?.transform }}
        >
          <ArenaField
            board={props.board}
            arenaId={props.arenaId}
            contains={props.origin()?.contains}
            followed={props.follow.rider()?.index}
            toggle={props.input.toggle}
          />
        </g>
        <Show when={props.origin()}>
          <Radar board={props.board} />
        </Show>
      </svg>
      <DriveControls board={props.board} />
      <Show when={props.board.round !== undefined}>
        <VisuallyHidden id={`${props.arenaId}-help`}>
          {t`Tap a rider or press Enter on it to toggle follow.`}
        </VisuallyHidden>
        <SpokenTurns board={props.board} />
      </Show>
      <TouchRegions
        regions={props.board.touchRegions}
        testId={props.board.testId}
      />
      <ArenaOverlay overlay={props.board.overlay} testId={props.board.testId} />
    </>
  );
}
type RiderCamera = ReturnType<typeof riderCamera>;
function arenaBox(board: TrailArenaProps) {
  const margin = wallRoom(board);
  const width = board.width + 2 * margin;
  const height = board.height + 2 * margin;
  return `${-margin} ${-margin} ${width} ${height}`;
}

function riderCamera(props: TrailArenaProps) {
  const [choice, setChoice] = createSignal<{
    scope: string;
    target: TrailRiderIndex | 'arena';
  }>();
  const local = createMemo(() =>
    props.riders
      .filter((r) => r.controlSlot !== null)
      .map((r) => r.index)
      .join(',')
  );
  const rider = createMemo(() => {
    if (props.round === undefined) return;
    const selected = choice();
    if (selected && selected.scope === local())
      return props.riders.find((r) => r.index === selected.target);
    if (props.camera === 'arena') return undefined;
    const own = props.riders.find((r) => String(r.index) === local());
    return own?.alive ? own : undefined;
  });
  return {
    rider,
    select: (target: TrailRiderIndex | 'arena') =>
      setChoice({ scope: local(), target }),
    session: () => (rider() ? `${rider()?.index}/${props.round}` : undefined),
  };
}

function followOrigin(board: TrailArenaProps, follow: RiderCamera) {
  type Tracking = {
    x: number;
    y: number;
    session: string;
    jump: boolean;
    transform: string;
    contains: (rider: TrailRider) => boolean;
  };
  return createMemo<Tracking | undefined>((previous) => {
    const session = follow.session();
    const rider = follow.rider();
    if (!session || !rider) return;
    const margin = wallRoom(board);
    const width = board.width + 2 * margin,
      height = board.height + 2 * margin;
    assert.positive(width, 'trail arena follow width must be positive');
    assert.positive(height, 'trail arena follow height must be positive');
    const prior = previous?.session === session ? previous : undefined;
    const axis = (cell: number, size: number, last?: number) =>
      followAxis(
        cell + 0.5 + margin,
        size,
        last === undefined ? undefined : last * size
      );
    const x = axis(rider.x, width, prior?.x),
      y = axis(rider.y, height, prior?.y);
    const jump =
      !prior ||
      Math.abs(x - prior.x * width) > 2 ||
      Math.abs(y - prior.y * height) > 2;
    const fitsFocusBracket = (cell: number, start: number, extent: number) =>
      cell + 0.5 >= start &&
      cell + 0.5 <= start + extent / FOLLOW_ZOOM - 2 * margin;
    const offset = (v: number) => (FOLLOW_ZOOM - 1) * margin - v * FOLLOW_ZOOM;
    return {
      session,
      contains: (head) =>
        fitsFocusBracket(head.x, x, width) &&
        fitsFocusBracket(head.y, y, height),
      x: x / width,
      y: y / height,
      jump,
      transform: `matrix(${FOLLOW_ZOOM},0,0,${FOLLOW_ZOOM},${offset(x)},${offset(y)})`,
    };
  });
}

type FocusProps = {
  contains: ((head: TrailRider) => boolean) | undefined;
  followed: TrailRiderIndex | undefined;
  toggle: (index: TrailRiderIndex) => void;
};
type FieldProps = FocusProps & { board: TrailArenaProps; arenaId: string };
function ArenaDeck(props: {
  arenaId: string;
  board: Pick<TrailArenaProps, 'width' | 'height'>;
  ground: number;
}) {
  return (
    <>
      <rect
        class={styles['ground']}
        fill={`url(#${props.arenaId}-deck)`}
        x={-props.ground}
        y={-props.ground}
        width={props.board.width + 2 * props.ground}
        height={props.board.height + 2 * props.ground}
        rx="0.5"
      />
      <rect
        class={styles['floor']}
        width={props.board.width}
        height={props.board.height}
        rx="0.5"
        fill={`url(#${props.arenaId}-grid)`}
      />
    </>
  );
}

function ArenaField(props: FieldProps) {
  const ground = () => groundRoom(props.board);
  const cells = createMemo(() =>
    withoutGlidingHeads(props.board.cells, props.board)
  );
  const shapes = createMemo(() =>
    trailShapes(cells(), props.board.width, props.board.height)
  );
  const tipped = (index: TrailRiderIndex) =>
    glideTrailCells(props.board.riders, index);
  return (
    <>
      <ArenaPatterns arenaId={props.arenaId} indices={TRAIL_RIDER_INDICES} />
      <ArenaDeck
        arenaId={props.arenaId}
        board={props.board}
        ground={ground()}
      />
      <CourseMarkers arenaId={props.arenaId} board={props.board} />
      <ArcadeMarkers board={props.board} />
      <TouchDivider board={props.board} ground={ground()} />
      <RiderTrails
        arenaId={props.arenaId}
        board={props.board}
        shapes={shapes()}
        tipped={tipped}
      />
      <StormOverlay arenaId={props.arenaId} board={props.board} />
      <rect
        class={styles['wall']}
        stroke={`url(#${props.arenaId}-rim)`}
        x={-ground()}
        y={-ground()}
        width={props.board.width + 2 * ground()}
        height={props.board.height + 2 * ground()}
        rx="0.5"
      />
      <Markers
        contains={props.contains}
        followed={props.followed}
        toggle={props.toggle}
        focusable={props.board.round !== undefined}
        riders={props.board.riders}
        crashes={props.board.crashes}
        counts={(index) => (shapes()[index]?.count ?? 0) + tipped(index)}
        scale={props.board.heads === 'large' ? LARGE_HEAD_SCALE : 1}
        testId={props.board.testId}
      />
    </>
  );
}

function FadingTailMask(props: {
  cells: TrailArenaProps['fadingCells'];
}): JSX.Element {
  return (
    <Show when={props.cells && props.cells.length > 0}>
      <g class={styles['tailFade']} data-tail-fade="">
        <For each={props.cells}>
          {(cell) => (
            <rect
              data-fade-stage={cell.stage}
              class={styles['tailFadeCell']}
              x={cell.x}
              y={cell.y}
              width="1"
              height="1"
            />
          )}
        </For>
      </g>
    </Show>
  );
}

function RiderTrails(props: {
  arenaId: string;
  board: TrailArenaProps;
  shapes: readonly (TrailShape | undefined)[];
  tipped: (index: TrailRiderIndex) => number;
}) {
  return (
    <>
      <For each={TRAIL_RIDER_INDICES}>
        {(index) => (
          <TrailPath
            arenaId={props.arenaId}
            index={index}
            shape={() => {
              const shape = props.shapes[index];
              return (
                shape && { ...shape, count: shape.count + props.tipped(index) }
              );
            }}
            testId={props.board.testId}
          />
        )}
      </For>
      <FadingTailMask cells={props.board.fadingCells} />
      <For keyed={false} each={props.board.riders}>
        {(rider) => <TrailTip arenaId={props.arenaId} rider={rider()} />}
      </For>
    </>
  );
}

function bracketScale(
  rider: TrailRider,
  riders: readonly TrailRider[],
  scale: number
): number {
  const here = rider.drawn ?? rider;
  let distance = Infinity;
  for (const other of riders) {
    if (other.index === rider.index) continue;
    const there = other.drawn ?? other;
    distance = Math.min(
      distance,
      Math.max(Math.abs(here.x - there.x), Math.abs(here.y - there.y))
    );
  }
  const divisor = 3.16 * scale;
  assert.positive(
    divisor,
    'trail arena bracket scale divisor must be positive'
  );
  return Math.max(0.65, Math.min(1, distance / divisor));
}

function Markers(
  props: FocusProps & {
    focusable: boolean;
    riders: TrailArenaProps['riders'];
    crashes: TrailArenaProps['crashes'];
    counts: (index: TrailRiderIndex) => number;
    scale: number;
    testId: string;
  }
): JSX.Element {
  return (
    <>
      <For keyed={false} each={props.riders}>
        {(rider) => (
          <RiderHead
            visible={
              props.followed === rider().index ||
              props.contains?.(rider()) !== false
            }
            focused={props.followed === rider().index}
            bracketScale={bracketScale(rider(), props.riders, props.scale)}
            toggle={props.focusable ? props.toggle : undefined}
            rider={rider()}
            trailCount={props.counts(rider().index)}
            scale={props.scale}
            testId={props.testId}
          />
        )}
      </For>
      <For keyed={false} each={props.crashes}>
        {(crash) => (
          <CrashMarker
            crash={crash()}
            scale={props.scale}
            testId={props.testId}
          />
        )}
      </For>
    </>
  );
}

function TouchRegions(props: {
  regions: TrailArenaProps['touchRegions'];
  testId: string;
}): JSX.Element {
  return (
    <Show when={props.regions}>
      {(regions) => (
        <div
          class={styles['touchRegions']}
          data-testid={`${props.testId}-touch-regions`}
        >
          <For each={regions()}>
            {(label, index) => (
              <span data-testid={`${props.testId}-touch-${index()}`}>
                {label}
              </span>
            )}
          </For>
        </div>
      )}
    </Show>
  );
}

function TouchDivider(props: { board: TrailArenaProps; ground: number }) {
  return (
    <Show when={props.board.touchRegions}>
      <path
        class={styles['touchDivider']}
        d={`M ${props.board.width / 2} ${-props.ground} V ${props.board.height + props.ground}`}
      />
    </Show>
  );
}

function SpokenTurns(props: { board: TrailArenaProps }) {
  return (
    <VisuallyHidden>
      <For keyed={false} each={props.board.riders}>
        {(read) => (
          <Show
            when={
              props.board.enabled && read().alive && read().controlSlot !== null
            }
          >
            <For each={['up', 'right', 'down', 'left'] as const}>
              {(heading) => (
                <button
                  onPointerDown={(event) => event.stopPropagation()}
                  type="button"
                  tabindex={-1}
                  aria-label={t`Steer ${read().label} ${heading}`}
                  data-testid={`${props.board.testId}-steer-${read().index}-${heading}`}
                  onClick={() => {
                    const slot = read().controlSlot;
                    if (slot !== null && props.board.enabled && read().alive)
                      props.board.onDirection(heading, slot);
                  }}
                />
              )}
            </For>
          </Show>
        )}
      </For>
    </VisuallyHidden>
  );
}

/** Render a non-interactive race layout with its starting riders. */
export function TrailPreview(props: {
  course: TrailCourse;
  starts: readonly { x: number; y: number; heading: TrailHeading }[];
}) {
  const id = createUniqueId();
  return (
    <svg
      width="100%"
      aria-hidden="true"
      viewBox={`0 0 ${props.course.width} ${props.course.height}`}
    >
      <ArenaPatterns arenaId={id} indices={[]} />
      <ArenaDeck board={props.course} arenaId={id} ground={0} />
      <CourseMarkers board={props.course} arenaId={id} />
      <StormOverlay board={props.course} arenaId={id} />
      <For each={TRAIL_RIDER_INDICES}>
        {(index) => (
          <Show when={props.starts[index]}>
            {(start) => (
              <g
                transform={`translate(${start().x + 0.5} ${start().y + 0.5}) rotate(${headingRotation(start().heading)})`}
              >
                <CycleHull index={index} />
              </g>
            )}
          </Show>
        )}
      </For>
    </svg>
  );
}
