import { Flagship } from '@product/game-ui-client/game-tile/board-art';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import {
  type BattleshipShipClass,
  paintFor,
  SHIP_LENGTHS,
  type ShipPaint,
  type WarshipState,
} from './hull-parts';

export type { BattleshipShipClass, WarshipState };

function CarrierArt(props: { readonly paint: ShipPaint }): JSX.Element {
  return (
    <g opacity={props.paint.opacity}>
      <path
        d="M12 21L70 10H450L488 30V70L450 90H70L12 79Z"
        fill={props.paint.hull}
        stroke={props.paint.stroke}
        stroke-width="5"
        stroke-dasharray={props.paint.dash}
      />
      <path
        d="M26 30L76 21H446L470 34V66L446 79H76L26 70Z"
        fill={props.paint.deck}
      />
      <path
        d="M44 53L450 39"
        stroke={props.paint.mark}
        stroke-width="6"
        stroke-dasharray="26 12"
      />
      <path
        d="M56 32v41m10-41v41m364-44v42m10-42v42"
        stroke={props.paint.stroke}
        stroke-width="5"
      />
      <path
        d="M260 61H350L363 73 350 85H260Z"
        fill={props.paint.detail}
        stroke={props.paint.hull}
        stroke-width="4"
      />
      <path d="M275 73h30m9 0h20" stroke={props.paint.mark} stroke-width="8" />
    </g>
  );
}

/** Top-down naval warship artwork scaled cleanly to its grid cell span. */
export function WarshipArtwork(props: {
  readonly ship: BattleshipShipClass;
  readonly orientation: 'h' | 'v';
  readonly state: WarshipState;
  readonly class?: string | undefined;
}): JSX.Element {
  const length = () => SHIP_LENGTHS[props.ship];
  const width = () => (props.orientation === 'h' ? length() * 100 : 100);
  const height = () => (props.orientation === 'h' ? 100 : length() * 100);
  const paint = () => paintFor(props.state);
  return (
    <svg
      class={props.class}
      viewBox={`0 0 ${String(width())} ${String(height())}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <g
        transform={
          props.orientation === 'v' ? 'translate(100 0) rotate(90)' : undefined
        }
      >
        <Switch>
          <Match when={props.ship === 'carrier'}>
            <CarrierArt paint={paint()} />
          </Match>
          <Match when={props.ship === 'battleship'}>
            <Flagship paint={paint()} />
          </Match>
          <Match when={props.ship === 'cruiser'}>
            <EscortArt ship="cruiser" paint={paint()} />
          </Match>
          <Match when={props.ship === 'submarine'}>
            <EscortArt ship="submarine" paint={paint()} />
          </Match>
          <Match when={length() === 1}>
            <g opacity={paint().opacity}>
              <path
                d="M12 18 H57 Q79 25 93 50 Q79 75 57 82 H12 L6 50Z"
                fill={paint().hull}
                stroke={paint().stroke}
                stroke-width="5"
                stroke-dasharray={paint().dash}
              />
              <path d="M21 31H52L70 50 52 69H21Z" fill={paint().deck} />
              <path d="M33 37V63" stroke={paint().mark} stroke-width="8" />
            </g>
          </Match>
          <Match when={length() === 2}>
            <EscortArt ship="destroyer" paint={paint()} />
          </Match>
        </Switch>
      </g>
    </svg>
  );
}

const hulls = {
  cruiser: {
    outline: 'M12 28 74 16H222Q261 19 290 50Q261 81 222 84H74L12 72Z',
    deck: 'M28 37 76 28H216Q247 28 269 50Q247 72 216 72H76L28 63Z',
    bridge: 'M100 36H180L198 50 180 64H100ZM222 40a10 10 0 1 0 .01 0',
    stripe: 'M53 32h11v36H53zM74 29h11v42H74z',
  },
  submarine: {
    outline:
      'M16 50 46 32V14H58V28Q94 19 144 19H222C310 19 310 81 222 81H144Q94 81 58 72V86H46V68Z',
    deck: 'M54 50Q90 31 150 31H221C285 31 285 69 221 69H150Q90 69 54 50Z',
    bridge: 'M142 39h38a11 11 0 0 1 0 22h-38a11 11 0 0 1 0-22',
    stripe: 'M212 31h11v38h-11z',
  },
  destroyer: {
    outline: 'M12 22H116L158 30 190 50 158 70 116 78H12Z',
    deck: 'M25 33H118L154 40 170 50 154 60 118 67H25Z',
    bridge: 'M82 39H120L132 50 120 61H82Z',
    stripe: 'M42 33h11v34H42z',
  },
};

/** The top-down drawing of one escort ship's hull, deck, bridge and stripe, painted with the colours and opacity it is given. */
function EscortArt(props: {
  readonly paint: ShipPaint;
  readonly ship: keyof typeof hulls;
}): JSX.Element {
  const shape = () => hulls[props.ship];
  return (
    <g opacity={props.paint.opacity}>
      <path
        d={shape().outline}
        fill={props.paint.hull}
        stroke={props.paint.stroke}
        stroke-width="5"
        stroke-linejoin="round"
        stroke-dasharray={props.paint.dash}
      />
      <path d={shape().deck} fill={props.paint.deck} />
      <path d={shape().bridge} fill={props.paint.hull} />
      <path d={shape().stripe} fill={props.paint.mark} />
    </g>
  );
}
