import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import styles from './progression-tile.module.css';

export type ProgressionGlyph =
  | 'king'
  | 'queen'
  | 'rook'
  | 'bishop'
  | 'knight'
  | 'pawn'
  | 'target';

const ART: Record<Exclude<ProgressionGlyph, 'target'>, readonly string[]> = {
  pawn: [
    'M16 3.1a3.35 3.35 0 1 1 0 6.7 3.35 3.35 0 0 1 0-6.7z',
    'M11.2 12.4h9.6c.7 0 1.2.6 1.1 1.3l-1.7 9.2H11.8' +
      'l-1.7-9.2c-.1-.7.4-1.3 1.1-1.3z',
    'M8.2 24.2h15.6v2.1H8.2z',
    'M6.6 26.6h18.8v2.2H6.6z',
  ],
  rook: [
    'M7.2 3.2h3.3v3.1h2.2V3.2h3.4v3.1h2.2V3.2h3.3V11H7.2z',
    'M9.4 11.4h13.2l.9 10.2H8.5z',
    'M7.4 22.2h17.2v2.2H7.4z',
    'M6.2 24.8h19.6v2.3H6.2z',
  ],
  knight: [
    'M10.2 27.2h12.4v-2.1H10.2z',
    'M9.4 24.6h11.2l-.2-1.8 2.2-2.4 1.6 1.5 1.5-2.3-2.4-1.6' +
      ' 1.5-3.4-2.7-1.2-.2-2.2-2.2.4-1.5-2.4-2.2 1.6-2.6-1.2' +
      '-1.2 3.2 1.6 1.4-2.4 2.6.6 2.6-2.2 2.2z',
  ],
  bishop: [
    'M16 2.1 22.6 13.2H9.4z',
    'M15.15 4.6h1.7v6.3h-1.7z',
    'M11.2 13.6h9.6l1.5 8.6H9.7z',
    'M8.2 22.8h15.6v2H8.2z',
    'M6.8 25.2h18.4v2.2H6.8z',
  ],
  queen: [
    'M5.6 12.4 9.4 4.8l3.2 6.2L16 3.2l3.4 7.8 3.2-6.2 3.8 7.6-1.6 3.2H7.2z',
    'M9.6 16.2h12.8l1.1 6.6H8.5z',
    'M7.6 23.2h16.8v2H7.6z',
    'M6.4 25.6h19.2v2.2H6.4z',
  ],
  king: [
    'M14.3 1.2h3.4V4h2.8v3.4h-2.8v2.8h-3.4V7.4H11.5V4h2.8z',
    'M8.4 12.2h15.2l-1.6 4.2H10z',
    'M10.6 16.8h10.8l1 6.4H9.6z',
    'M8 23.6h16v2.1H8z',
    'M6.6 26.1h18.8v2.2H6.6z',
  ],
};

export function ProgressionGlyphArt(props: {
  glyph: ProgressionGlyph;
}): JSX.Element {
  return (
    <svg class={styles['glyph']} viewBox="0 0 32 32" aria-hidden="true">
      <Show
        when={props.glyph === 'target'}
        fallback={
          <For each={ART[props.glyph === 'target' ? 'pawn' : props.glyph]}>
            {(d) => <path fill="currentColor" d={d} />}
          </For>
        }
      >
        <circle
          cx="16"
          cy="16"
          r="11"
          fill="none"
          stroke="currentColor"
          stroke-width="2.4"
        />
        <circle
          cx="16"
          cy="16"
          r="6.2"
          fill="none"
          stroke="currentColor"
          stroke-width="2.4"
        />
        <circle cx="16" cy="16" r="2.3" fill="currentColor" />
      </Show>
    </svg>
  );
}
