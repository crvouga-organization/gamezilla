import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import {
  colors,
  Enamel,
  heart,
  ink,
  type Painting,
  star,
  white,
} from './create-icon';

function ClothHat(p: Painting): JSX.Element {
  const accent = () => colors[p.look.accent];
  return (
    <Switch>
      <Match when={p.look.hat === 'cap'}>
        <Enamel
          paint={p.paint}
          d="M-70 4Q-52 -46 7 -42Q67 -39 89 29Q23 -15 -70 4Z"
          fill={accent()}
        />
        <path d="M-57 -1Q-110 -2 -102 12Q-93 22 18 5L90 29Q35 -10 -57 -1Z" />
        <path d="M-3 -40Q-24 -33 -24 -6" fill="none" stroke-width="2.5" />
      </Match>
      <Match when={p.look.hat === 'beanie'}>
        <Enamel
          paint={p.paint}
          d="M-64 7Q-57 -46 4 -44Q76 -44 90 29Q37 1 -64 7Z"
          fill={accent()}
        />
        <Enamel
          paint={p.paint}
          d="M-72 2Q-6 -27 96 18L92 42Q22 4 -81 26Z"
          fill={accent()}
        />
        <path d="M-45 3v13M-32 2v13M-19 1v13" stroke-width="3" opacity=".44" />
      </Match>
      <Match when={p.look.hat === 'party'}>
        <Enamel
          paint={p.paint}
          fill={accent()}
          d="M-29 3L4 -48L31 3Q0 18 -29 3Z"
        />
        <path
          d="M-12 -19L12 -28M-20 -5L19 -16"
          stroke={white}
          stroke-width="7"
        />
        <circle cy="-45" cx="4" r="8" fill={colors.honey} />
      </Match>
    </Switch>
  );
}
/**
 * Draws the selected hat in head coordinates so it moves with the head and
 * uses the chosen accent color.
 */
export function Headwear(p: Painting): JSX.Element {
  const accent = () => colors[p.look.accent];
  return (
    <g transform="translate(137 61) rotate(-8)" fill={accent()}>
      <Switch>
        <Match when={p.look.hat === 'sprout'}>
          <path d="M0 3Q-6 -14 9 -30" fill="none" />
          <Enamel
            paint={p.paint}
            d="M-1 -12Q-29 -9 -35 -37Q-8 -41 -1 -12ZM1 -16Q3 -48 32 -45Q32 -18 1 -16Z"
            fill={colors.mint}
          />
          <path d="M9 -24L21 -35" stroke={white} opacity=".61" />
        </Match>
        <Match when={p.look.hat === 'flower'}>
          <g transform="translate(29 10) rotate(15) scale(1.16)">
            <Enamel
              paint={p.paint}
              d="M-7 -12C-6 -31 15 -25 9 -10C24 -18 31 2 13 4C26 17 9 28 2 13C-5 31 -24 16 -12 5C-31 4 -23 -21 -7 -12Z"
              fill={accent()}
              width={3.1}
            />
            <circle r="8.5" fill={colors.honey} stroke-width="2.5" />
            <circle r="3" cx="-2" cy="-3" fill={white} stroke="none" />
          </g>
        </Match>
        <Match when={p.look.hat === 'crown'}>
          <Enamel
            paint={p.paint}
            d="M-35 3L-44 -34L-19 -20L1 -48L20 -20L45 -34L36 3Q2 12 -35 3Z"
            fill={colors.honey}
          />
          <path d="M1 -29L10 -17L1 -5L-8 -17Z" stroke-width="3" />
          <path d="M-25 -9h2M23 -9h2" stroke-width="6" />
        </Match>
      </Switch>
      <ClothHat {...p} />
    </g>
  );
}

/**
 * Draws the selected neck accessory in the current body transform. An empty
 * selection leaves the neck bare.
 */
export function Collar(p: Painting): JSX.Element {
  const accent = () => colors[p.look.accent];
  return (
    <Show when={p.look.neck !== 'none'}>
      <g fill={accent()}>
        <Enamel
          paint={p.paint}
          fill={accent()}
          d="M114 242Q166 267 226 224L241 250Q190 294 99 268Z"
        />
        <Switch>
          <Match when={p.look.neck === 'scarf'}>
            <path d="M135 270L127 327L88 321L112 260Z" />
            <path
              d="M111 287L128 292M107 299L125 304"
              stroke={white}
              stroke-width="6"
            />
            <path
              d="M145 265Q193 270 220 243"
              stroke={white}
              opacity=".58"
              fill="none"
            />
          </Match>
          <Match when={p.look.neck === 'bandana'}>
            <path d="M100 263L129 315L225 254Q175 283 100 263Z" />
          </Match>
          <Match when={p.look.neck === 'bow'}>
            <Enamel
              paint={p.paint}
              fill={accent()}
              d="M139 268Q82 227 91 268Q80 315 140 282Q203 322 191 271Q202 228 139 268Z"
            />
            <circle cx="140" cy="275" r="12" />
          </Match>
          <Match when={p.look.neck === 'bell'}>
            <circle cx="137" cy="281" r="17" fill={colors.honey} />
            <path d="M137 283v15M132 283h10" />
          </Match>
          <Match when={p.look.neck === 'armor'}>
            <Enamel
              paint={p.paint}
              fill={colors.stone}
              d="M84 309L101 266L139 291L235 236L271 262L219 316L151 348Z"
            />
            <path d="M116 282L136 292L160 278L145 311L131 316Z" />
            <path
              d="M178 294L235 260M188 306L237 277"
              fill="none"
              stroke={ink}
              stroke-width="7"
            />
          </Match>
        </Switch>
      </g>
    </Show>
  );
}

/**
 * Positions the toy beside a portrait. Supply the paw angle in degrees to hold
 * the toy in a full body pose.
 */
export function Toy(p: Painting & { angle?: number }): JSX.Element {
  const held = () => p.angle !== undefined;
  const angle = () => p.angle ?? 0;
  const transform = () =>
    held()
      ? `translate(-17 ${angle() > 75 ? 47 : 34}) rotate(${-angle()}) scale(-.78 .78)`
      : 'translate(248 218) rotate(-14)';
  return (
    <Show when={p.look.toy !== 'none'}>
      <g transform={transform()}>
        <Switch>
          <Match when={p.look.toy === 'heart' || p.look.toy === 'star'}>
            <path
              d={p.look.toy === 'heart' ? heart : star}
              fill={p.look.toy === 'heart' ? colors.berry : colors.honey}
              transform="scale(1.8)"
              stroke-width="2"
            />
          </Match>
          <Match when={p.look.toy === 'die'}>
            <rect
              x="-18"
              y="-18"
              width="36"
              height="36"
              rx="9"
              fill={colors.pearl}
            />
            <path d="M-9 -9h.1M0 0h.1M9 9h.1" stroke-width="7" />
          </Match>
          <Match when={p.look.toy === 'leaf'}>
            <path d="M-12 21Q-26 -22 20 -25Q21 15 -12 21Z" fill={colors.mint} />
            <path d="M-12 21L5 -5" stroke={colors.forest} />
          </Match>
          <Match when={p.look.toy === 'balloon'}>
            <path
              d={held() ? 'M-9 -2Q54 -17 47 -98' : 'M0 12Q9 24 -8 35'}
              stroke={white}
              fill="none"
            />
            <g
              transform={held() ? 'translate(47 -117) scale(1.35)' : undefined}
            >
              <path
                d="M0 16C-33 -6 -14 -37 6 -30Q33 -19 0 16Z"
                fill={colors.berry}
              />
              <path d="M-9 -13Q-9 -19 -4 -21" stroke={white} fill="none" />
            </g>
          </Match>
        </Switch>
      </g>
    </Show>
  );
}
/**
 * Overlays hearts on a portrait while the dinosaur reacts to a pet. The parent
 * controls when they disappear.
 */
export function Delight(): JSX.Element {
  return (
    <g fill={colors.berry} stroke={white} stroke-width="2">
      <path transform="translate(270 87) rotate(19) scale(1.7)" d={heart} />
      <path transform="translate(45 112) rotate(-17) scale(1.5)" d={heart} />
      <path transform="translate(230 42)" d={heart} />
    </g>
  );
}
