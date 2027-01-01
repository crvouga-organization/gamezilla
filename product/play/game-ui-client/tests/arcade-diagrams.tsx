import type { JSX } from '@solidjs/web';
import { createUniqueId, Show } from 'solid-js';
import { CourtBall, CourtLines, CourtPaddle } from '../src/game-tile/board-art';
import paint from '../src/game-tile/game-tile.module.css';
import {
  CycleHull,
  TRAIL_PALETTE,
  TrailPattern,
} from '../src/game-tile/puzzle-art';
import { IconFrame, IconWell } from './board-diagrams';

type TileLetter = 'C' | 'A' | 'T';
type TilePoints = 1 | 3;

const LETTER_PATHS: Readonly<Record<TileLetter, string>> = {
  C: 'M66 36C62 29 55 25 47 25 34 25 25 35 25 48 25 61 34 71 47 71 55 71 62 67 66 60L57 55C55 59 51 61 47 61 40 61 36 56 36 48 36 40 40 35 47 35 51 35 55 37 57 41Z',
  A: 'M47 25L68 71H57L53 61H41L37 71H26ZM47 39L43 52H51Z',
  T: 'M26 25H68V35H53V71H41V35H26Z',
};

const POINT_PATHS: Readonly<Record<TilePoints, string>> = {
  1: 'M87 74H92V94H87V80L83 82V78Z',
  3: 'M79 78C81 75 84 74 87 74 91 74 94 76 94 79 94 81 93 83 90 84 93 85 95 86 95 89 95 92 91 94 87 94 83 94 80 93 78 90L82 88C83 89 85 90 87 90 89 90 90 89 90 88 90 86 89 85 86 85H84V82H86C88 82 89 81 89 80 89 78 88 78 86 78 84 78 83 78 82 80Z',
};

function LetterSquare(props: {
  x: number;
  y: number;
  square?: string;
  letter?: TileLetter;
  points?: TilePoints;
}): JSX.Element {
  return (
    <svg x={props.x} y={props.y} width="10" height="10" viewBox="0 0 100 100">
      <rect
        width="100"
        height="100"
        class={paint['wordSquare']}
        data-square={props.square}
        data-state={props.letter ? 'committed' : 'empty'}
      />
      <Show when={props.letter}>
        {(letter) => (
          <g fill="var(--word-ink)">
            <path d={LETTER_PATHS[letter()]} fill-rule="evenodd" />
            <Show when={props.points}>
              {(points) => <path d={POINT_PATHS[points()]} />}
            </Show>
          </g>
        )}
      </Show>
    </svg>
  );
}

export function Letters(): JSX.Element {
  return (
    <g class={paint['wordSurface']}>
      <IconFrame fill="var(--word-tray)" />
      <LetterSquare x={4} y={4} square="TW" />
      <LetterSquare x={15} y={4} />
      <LetterSquare x={26} y={4} square="DL" />
      <LetterSquare x={4} y={15} letter="C" points={3} />
      <LetterSquare x={15} y={15} letter="A" points={1} />
      <LetterSquare x={26} y={15} letter="T" points={1} />
      <LetterSquare x={4} y={26} square="TL" />
      <LetterSquare x={15} y={26} />
      <LetterSquare x={26} y={26} square="DW" />
    </g>
  );
}

export function TrailIcon(): JSX.Element {
  const id = `trail-icon-${createUniqueId()}`;
  return (
    <>
      <defs>
        <TrailPattern id={id} index={1} scale={3.5} />
      </defs>
      <IconFrame fill={TRAIL_PALETTE.rim} />
      <IconWell fill={TRAIL_PALETTE.deck} />
      <g fill="none" stroke-width="3.6" stroke-linejoin="round">
        <path d="M7 32V15H23" stroke={TRAIL_PALETTE.riders[0]} />
        <path d="M33 8V25H17" stroke={`url(#${id})`} />
      </g>
      <g transform="translate(23 15) rotate(90) scale(4)">
        <CycleHull index={0} />
      </g>
      <g transform="translate(17 25) rotate(270) scale(4)">
        <CycleHull index={1} />
      </g>
    </>
  );
}

export function CourtArtwork(): JSX.Element {
  return (
    <g data-game-surface="pong">
      <CourtLines miniature />
      <CourtPaddle x={7} y={15} width={5} height={17} color="player1" />
      <CourtPaddle x={33} y={25} width={5} height={17} color="player2" />
      <CourtBall x={24} y={13} radius={3.4} />
    </g>
  );
}
