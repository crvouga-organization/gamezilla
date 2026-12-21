import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import styles from './pong-effects.module.css';

const icons = {
  split: '×2',
  giant: '↕',
  shrink: '−',
  surge: '»',
  slow: 'Ⅱ',
  curve: '↶',
  magnet: '∩',
  shield: '◇',
  ghost: '◌',
  smash: '✦',
};
type EffectProps = {
  readonly state: {
    phase: string;
    ball: { x: number; y: number; vx: number; vy: number };
    stats?: { impact: number; x: number; y: number } | undefined;
    variant?:
      | {
          curve: number;
          arcade?:
            | {
                active: string | null;
                beneficiary: string;
                clock: number;
                pickup: {
                  kind: keyof typeof icons;
                  x: number;
                  y: number;
                  ready: number;
                } | null;
                extra: { x: number; y: number } | null;
              }
            | undefined;
        }
      | undefined;
  };
};

/**
 * Draws the ball trail from its velocity during play and shows spin and
 * impacts when present. Optional arcade state adds pickups, a shield or
 * an extra ball. The ghost effect hides the trail, spin and impact rings.
 */
export function ArcadeEffects(props: EffectProps): JSX.Element {
  const arcade = () => props.state.variant?.arcade;
  const visibility = createMemo(() =>
    props.state.phase === 'playing' ? 'visible' : 'hidden'
  );
  return (
    <g class={styles['layer']} visibility={visibility()}>
      <Show when={arcade()?.pickup}>
        {(p) => (
          <g
            data-testid="pong-pickup"
            transform={`translate(${p().x} ${p().y})`}
          >
            <circle r="32" class={styles['coin']} stroke-width="4" />
            <circle
              r={36 + Math.max(0, p().ready - (arcade()?.clock ?? 0))}
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-dasharray="7 6"
            />
            <text
              y="11"
              text-anchor="middle"
              fill="currentColor"
              font-size="34"
              font-weight="700"
            >
              {icons[p().kind]}
            </text>
          </g>
        )}
      </Show>
      <Show when={arcade()?.active === 'shield'}>
        <rect
          x={arcade()?.beneficiary === 'left' ? 2 : 1186}
          y="10"
          width="12"
          height="780"
          rx="6"
          fill="currentColor"
        />
      </Show>
      <Show when={arcade()?.extra}>
        {(b) => (
          <circle
            data-testid="pong-extra"
            cx={b().x}
            cy={b().y}
            r="14"
            fill="currentColor"
            stroke-width="3"
            class={styles['extra']}
          />
        )}
      </Show>
      <FlightEffects state={props.state} />
    </g>
  );
}

function FlightEffects(props: EffectProps) {
  const arcade = () => props.state.variant?.arcade;
  const ball = () => props.state.ball;
  const impact = createMemo(() => props.state.stats?.impact ?? 0);
  const motionOpacity = createMemo(() =>
    arcade()?.active === 'ghost' ? 0 : 1
  );
  const impactTransform = createMemo(
    () => `translate(${props.state.stats?.x ?? 0} ${props.state.stats?.y ?? 0})`
  );
  return (
    <g class={styles['motion']} opacity={motionOpacity()}>
      <For each={[1, 2, 3, 4]} keyed={false}>
        {(i) => (
          <circle
            cx={ball().x - ball().vx * i() * 0.025}
            cy={ball().y - ball().vy * i() * 0.025}
            r={13 - i() * 2}
            opacity={0.6 - i() * 0.12}
            fill="currentColor"
          />
        )}
      </For>
      <Show when={props.state.variant?.curve}>
        <circle
          cx={ball().x}
          cy={ball().y}
          r={19 + Math.abs(props.state.variant?.curve ?? 0) * 8}
          fill="none"
          stroke="currentColor"
          stroke-width="4"
          stroke-dasharray="12 8"
        />
      </Show>
      <g
        transform={impactTransform()}
        opacity={impact() / 12}
        stroke="currentColor"
        fill="none"
      >
        <circle r={76 - impact() * 5} stroke-width="3" />
        <circle
          r={94 - impact() * 5}
          stroke-width="12"
          stroke-dasharray="4 22"
        />
      </g>
    </g>
  );
}
