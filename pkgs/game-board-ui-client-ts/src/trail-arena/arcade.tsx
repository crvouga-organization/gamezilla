import { t } from '@lingui/core/macro';
import { TRAIL_PALETTE } from '@pkgs/game-ui-client-ts/game-tile/puzzle-art';
import { useUiCue } from '@pkgs/ui-root-client-ts/theme-context';
import { createMemo, For, Show } from 'solid-js';
import { trailShapes } from './geometry';
import styles from './trail-arena.module.css';
import type { TrailArenaProps } from './types';

type Props = { board: TrailArenaProps };

/**
 * Maps the board's trail cells into a miniature view in the upper right
 * of the arena. Dots mark the centers of living riders' cells.
 */
export function Radar(props: Props) {
  const shapes = createMemo(() =>
    trailShapes(props.board.cells, props.board.width, props.board.height)
  );
  return (
    <g
      aria-hidden="true"
      class={styles['radar']}
      transform={`translate(${props.board.width * 0.77} 0) scale(0.23)`}
    >
      <rect width={props.board.width} height={props.board.height} rx="1" />
      <For each={shapes()}>
        {(shape, index) => (
          <path
            style={{ '--rider-color': TRAIL_PALETTE.riders[index()] }}
            d={shape.d}
          />
        )}
      </For>
      <For keyed={false} each={props.board.riders}>
        {(r) => (
          <Show when={r().alive}>
            <circle
              style={{ '--rider-color': TRAIL_PALETTE.riders[r().index] }}
              cx={r().x + 0.5}
              cy={r().y + 0.5}
              r="1.4"
            />
          </Show>
        )}
      </For>
    </g>
  );
}

/**
 * Places pickup symbols and sparks at cell centers on the arena SVG.
 * Each pad supplies its own symbol and title through the board's optional
 * arcade state.
 */
export function ArcadeMarkers(props: Props) {
  return (
    <>
      <For keyed={false} each={props.board.arcade?.pads}>
        {(p) => (
          <g
            class={styles['pickup']}
            data-pickup={p().label}
            transform={`translate(${p().x + 0.5} ${p().y + 0.5})`}
          >
            <title>{p().label}</title>
            <circle r="0.88" />
            <text font-size="1.3" text-anchor="middle" y="0.4">
              {p().symbol}
            </text>
          </g>
        )}
      </For>
      <For keyed={false} each={props.board.arcade?.sparks}>
        {(r) => (
          <path
            class={styles['grind']}
            transform={`translate(${r().x + 0.5} ${r().y + 0.5})`}
            d="M-1 -1l-.6 -.4M1 1l.7 .5M-1 1l-.4 .6M1 -1l.4 -.6"
          />
        )}
      </For>
    </>
  );
}

/**
 * Shows each arcade driver's energy and calls their activation handler
 * for Boost or Brake. Enabled drivers need at least four energy units
 * to boost or three to brake.
 */
export function DriveControls(props: Props) {
  const cue = useUiCue();
  return (
    <Show when={props.board.arcade}>
      <div class={styles['drive']}>
        <For keyed={false} each={props.board.arcade?.drivers}>
          {(driver) => (
            <div>
              <span>{driver().label}</span>
              <meter
                aria-label={t`Energy`}
                min={0}
                max={10}
                value={driver().energy}
              />
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                disabled={!driver().enabled || driver().energy < 4}
                onClick={() => {
                  cue('choose');
                  driver().activate('boost');
                }}
              >{t`Boost`}</button>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                disabled={!driver().enabled || driver().energy < 3}
                onClick={() => {
                  cue('choose');
                  driver().activate('brake');
                }}
              >{t`Brake`}</button>
            </div>
          )}
        </For>
      </div>
    </Show>
  );
}
