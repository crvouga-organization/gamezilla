import { CSS_VAR_COLORS } from '@platform/ui-shared/css-vars';
import type { JSX } from '@solidjs/web';
import { createUniqueId, For, Show } from 'solid-js';
import {
  AFLOAT_PAINT,
  carvedKnight,
  crownedKing,
  DiscStamp,
  deck,
  type Figure,
  FLEET_COLORS,
  Flagship,
  figureInk,
  figurePaper,
  figureStroke,
  PATH_ART,
  type PlayingSuit,
  pathColor,
  pathPoints,
  pathX,
  pathY,
  rackPaint,
  suits,
} from '../src/game-tile/board-art';

const SCRIM = 'var(--ui-color-on-tint-scrim)';
const HIGHLIGHT = 'var(--ui-color-highlight)';

export function IconFrame(props: { fill: string }): JSX.Element {
  return <rect width="40" height="40" rx="9" fill={props.fill} />;
}

export function IconWell(props: {
  fill: string;
  opacity?: number | undefined;
}): JSX.Element {
  return (
    <rect
      x="2.5"
      y="2.5"
      width="35"
      height="35"
      rx="6.5"
      fill={props.fill}
      fill-opacity={props.opacity}
    />
  );
}

function IconRim(): JSX.Element {
  return (
    <path
      d="M.5 14V9.5A9 9 0 0 1 9.5 .5H26"
      fill="none"
      stroke={HIGHLIGHT}
      stroke-opacity=".16"
      stroke-width=".8"
      stroke-linecap="round"
    />
  );
}

function MiniFigure(props: {
  figure: Figure;
  white: boolean;
  transform: string;
}): JSX.Element {
  return (
    <g
      transform={props.transform}
      stroke={props.white ? figureInk : figurePaper}
      stroke-width={figureStroke}
      stroke-linejoin="round"
      stroke-linecap="round"
    >
      <path
        d={props.figure.body}
        fill={props.white ? figurePaper : figureInk}
      />
      <path d={props.figure.cuts} fill="none" />
    </g>
  );
}

export function Checkered(): JSX.Element {
  const squares = `checkered-icon-${createUniqueId()}`;
  return (
    <>
      <defs>
        <pattern
          id={squares}
          x="2.5"
          y="2.5"
          width="17.5"
          height="17.5"
          patternUnits="userSpaceOnUse"
        >
          <rect width="8.75" height="8.75" fill={CSS_VAR_COLORS.boardLight} />
          <rect
            x="8.75"
            y="8.75"
            width="8.75"
            height="8.75"
            fill={CSS_VAR_COLORS.boardLight}
          />
        </pattern>
      </defs>
      <IconFrame fill={CSS_VAR_COLORS.boardDark} />
      <IconWell fill={CSS_VAR_COLORS.boardDark} />
      <IconWell fill={`url(#${squares})`} />
      <rect
        x="2.5"
        y="2.5"
        width="35"
        height="35"
        rx="6.5"
        fill="none"
        stroke={SCRIM}
        stroke-opacity=".3"
      />
      <MiniFigure
        figure={carvedKnight}
        white={false}
        transform="translate(12 1) scale(.63)"
      />
      <MiniFigure
        figure={crownedKing}
        white
        transform="translate(-1 8) scale(.66)"
      />
      <IconRim />
    </>
  );
}

const RACK = [
  [0, 1, 0],
  [1, 2, 0],
  [2, 1, 2],
] as const;

export function DiscsIcon(): JSX.Element {
  return (
    <>
      <IconFrame fill={rackPaint.surface} />
      {RACK.flatMap((row, y) =>
        row.map((side, x) => (
          <g transform={`translate(${3 + x * 12} ${3 + y * 12}) scale(.25)`}>
            <circle
              cx="20"
              cy="20"
              r="20"
              fill={
                side === 0
                  ? rackPaint.hole
                  : side === 1
                    ? rackPaint.red
                    : rackPaint.gold
              }
            />
            <Show when={side !== 0}>
              <DiscStamp side={side} />
            </Show>
          </g>
        ))
      )}
    </>
  );
}

export function Fleet(): JSX.Element {
  return (
    <>
      <IconFrame fill={FLEET_COLORS.sea} />
      <IconWell fill={FLEET_COLORS.water} />
      <path
        d="M11.25 3v34M20 3v34M28.75 3v34M3 11.25h34M3 20h34M3 28.75h34"
        stroke={FLEET_COLORS.steel}
        stroke-opacity=".28"
        stroke-width=".5"
      />
      <g transform="translate(2.5 11.25) scale(.0875)">
        <Flagship paint={AFLOAT_PAINT} />
      </g>
      <circle
        cx="24.375"
        cy="15.625"
        r="3.7"
        fill={FLEET_COLORS.hit}
        stroke={FLEET_COLORS.sea}
      />
      <path
        d="m23 14.25 2.75 2.75m0-2.75L23 17"
        stroke={FLEET_COLORS.sea}
        stroke-width="1.4"
        stroke-linecap="round"
      />
      <circle
        cx="15.625"
        cy="24.375"
        r="1.75"
        fill="none"
        stroke={FLEET_COLORS.ink}
        stroke-width="1.25"
      />
    </>
  );
}

function PlayingCard(props: {
  transform: string;
  suit: PlayingSuit;
}): JSX.Element {
  const pip = () => suits[props.suit];
  return (
    <g transform={props.transform} fill={pip().ink}>
      <rect
        width="18"
        height="25"
        rx="2"
        fill={deck.paper}
        stroke={deck.rail}
        stroke-width=".6"
      />
      <path d={pip().path} transform="translate(3 7) scale(.5)" />
      <path d={pip().path} transform="translate(1.6 1.8) scale(.18)" />
      <path d={pip().path} transform="translate(16.4 23.2) scale(-.18)" />
    </g>
  );
}

export function Cards(): JSX.Element {
  return (
    <>
      <IconFrame fill={deck.rail} />
      <IconWell fill={deck.felt} />
      <PlayingCard transform="translate(5 9) rotate(-16 9 12)" suit="spades" />
      <PlayingCard transform="translate(17 6) rotate(13 9 12)" suit="hearts" />
    </>
  );
}

const LINKS = [
  { label: '1', tone: 'orange', cells: [0, 3, 6, 7] },
  { label: '2', tone: 'purple', cells: [2, 1, 4, 5, 8] },
] as const;

export function Paths(): JSX.Element {
  return (
    <>
      <IconFrame fill={PATH_ART.canvas} />
      <g transform="translate(2 2) scale(.12)">
        <path
          d="M100 0v300M200 0v300M0 100h300M0 200h300"
          stroke={PATH_ART.grid}
          stroke-width="3"
        />
        <For each={LINKS}>
          {({ tone, cells, label }) => (
            <g fill={pathColor(tone)}>
              <polyline
                points={pathPoints(cells, 3)}
                fill="none"
                stroke={pathColor(tone)}
                stroke-width={PATH_ART.width}
                stroke-linejoin="round"
              />
              <For each={[cells[0], ...cells.slice(-1)]}>
                {(cell) => (
                  <g
                    transform={`translate(${pathX(cell, 3)} ${pathY(cell, 3)})`}
                  >
                    <circle r={PATH_ART.diameter / 2} />
                    <path
                      data-digit={label}
                      d={
                        label === '1'
                          ? 'M-8 -8L2 -15V15M-7 15H11'
                          : 'M-10 -8C-9 -19 11 -19 10 -7C10 0 -2 5 -10 15H11'
                      }
                      fill="none"
                      stroke={PATH_ART.canvas}
                      stroke-width="8"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </g>
                )}
              </For>
            </g>
          )}
        </For>
      </g>
    </>
  );
}
