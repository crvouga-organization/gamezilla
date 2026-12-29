import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import styles from './paddle-court.module.css';

export type CourtObstacles = {
  readonly resting?: boolean | undefined;
  readonly bumpers: readonly {
    readonly id: number;
    readonly x: number;
    readonly y: number;
    readonly radius: number;
  }[];
  readonly portals: readonly {
    readonly id: number;
    readonly x: number;
    readonly y: number;
    readonly radius: number;
    readonly tone: 'sky' | 'accent';
  }[];
  readonly barriers: readonly {
    readonly id: number;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  }[];
  readonly vortex: {
    readonly x: number;
    readonly y: number;
    readonly radius: number;
  } | null;
};

function VortexLayer(props: {
  readonly vortex: NonNullable<CourtObstacles['vortex']>;
  readonly testId: string;
}): JSX.Element {
  return (
    <g
      class={styles['vortex']}
      data-testid={`${props.testId}-vortex`}
      aria-hidden="true"
    >
      <circle
        class={styles['vortexOuter']}
        cx={props.vortex.x}
        cy={props.vortex.y}
        r={props.vortex.radius}
      />
      <circle
        class={styles['vortexMid']}
        cx={props.vortex.x}
        cy={props.vortex.y}
        r={props.vortex.radius * 0.68}
      />
      <circle
        class={styles['vortexInner']}
        cx={props.vortex.x}
        cy={props.vortex.y}
        r={props.vortex.radius * 0.36}
      />
    </g>
  );
}

function BumpersLayer(props: {
  readonly bumpers: CourtObstacles['bumpers'];
  readonly testId: string;
}): JSX.Element {
  return (
    <For keyed={false} each={props.bumpers}>
      {(bumper) => (
        <g
          class={styles['bumper']}
          data-testid={`${props.testId}-bumper-${bumper().id}`}
        >
          <circle
            class={styles['bumperHalo']}
            cx={bumper().x}
            cy={bumper().y}
            r={bumper().radius + 8}
          />
          <circle
            class={styles['bumperBody']}
            cx={bumper().x}
            cy={bumper().y}
            r={bumper().radius}
          />
          <circle
            class={styles['bumperRing']}
            cx={bumper().x}
            cy={bumper().y}
            r={bumper().radius * 0.58}
          />
          <circle
            class={styles['bumperCore']}
            cx={bumper().x}
            cy={bumper().y}
            r={bumper().radius * 0.22}
          />
        </g>
      )}
    </For>
  );
}

function PortalsLayer(props: {
  readonly portals: CourtObstacles['portals'];
  readonly testId: string;
}): JSX.Element {
  return (
    <For keyed={false} each={props.portals}>
      {(portal) => (
        <g
          class={styles['portal']}
          data-tone={portal().tone}
          data-testid={`${props.testId}-portal-${portal().id}`}
        >
          <circle
            class={styles['portalHalo']}
            cx={portal().x}
            cy={portal().y}
            r={portal().radius + 9}
          />
          <circle
            class={styles['portalSwirl']}
            cx={portal().x}
            cy={portal().y}
            r={portal().radius}
            style={{ 'transform-origin': `${portal().x}px ${portal().y}px` }}
          />
          <circle
            class={styles['portalWell']}
            cx={portal().x}
            cy={portal().y}
            r={portal().radius * 0.62}
          />
          <circle
            class={styles['portalCore']}
            cx={portal().x}
            cy={portal().y}
            r={portal().radius * 0.24}
          />
        </g>
      )}
    </For>
  );
}

function BarriersLayer(props: {
  readonly barriers: CourtObstacles['barriers'];
  readonly height: number;
  readonly testId: string;
}): JSX.Element {
  return (
    <For keyed={false} each={props.barriers}>
      {(barrier) => (
        <g
          class={styles['barrier']}
          data-testid={`${props.testId}-barrier-${barrier().id}`}
        >
          <line
            class={styles['barrierTrack']}
            x1={barrier().x}
            y1={28}
            x2={barrier().x}
            y2={props.height - 28}
          />
          <rect
            class={styles['barrierBody']}
            x={barrier().x - barrier().width / 2}
            y={barrier().y - barrier().height / 2}
            width={barrier().width}
            height={barrier().height}
            rx={barrier().width / 2}
          />
          <line
            class={styles['barrierCore']}
            x1={barrier().x}
            y1={barrier().y - barrier().height / 2 + 16}
            x2={barrier().x}
            y2={barrier().y + barrier().height / 2 - 16}
          />
        </g>
      )}
    </For>
  );
}

/**
 * Draws the court's vortex, bumpers, portals and barriers in SVG court
 * coordinates. The court height sets the length of the barrier tracks.
 * Resting obstacles are drawn faintly. Omit obstacles for a clear court.
 */
export function CourtObstaclesLayer(props: {
  readonly obstacles?: CourtObstacles | undefined;
  readonly height: number;
  readonly testId: string;
}): JSX.Element {
  return (
    <Show when={props.obstacles}>
      {(obstacles) => (
        <g
          class={styles['obstacles']}
          data-resting={obstacles().resting === true ? 'true' : undefined}
        >
          <Show when={obstacles().vortex}>
            {(vortex) => (
              <VortexLayer vortex={vortex()} testId={props.testId} />
            )}
          </Show>
          <BumpersLayer bumpers={obstacles().bumpers} testId={props.testId} />
          <PortalsLayer portals={obstacles().portals} testId={props.testId} />
          <BarriersLayer
            barriers={obstacles().barriers}
            height={props.height}
            testId={props.testId}
          />
        </g>
      )}
    </Show>
  );
}
