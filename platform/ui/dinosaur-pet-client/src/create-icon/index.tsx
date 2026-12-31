import type { JSX } from '@solidjs/web';
import { createUniqueId, For } from 'solid-js';
import type { DinosaurParts } from '../catalog';

export const ink = 'var(--dino-outline)';
export const white = 'var(--dino-white)';
export const colors = {
  stone: 'var(--dino-stone)',
  pearl: 'var(--dino-pearl)',
  ink: 'var(--dino-ink)',
  mint: 'var(--dino-mint)',
  sky: 'var(--dino-sky)',
  berry: 'var(--dino-berry)',
  lilac: 'var(--dino-lilac)',
  peach: 'var(--dino-peach)',
  honey: 'var(--dino-honey)',
  forest: 'var(--dino-forest)',
  ocean: 'var(--dino-ocean)',
  ember: 'var(--dino-ember)',
};
const iris = {
  umber: 'var(--dino-umber)',
  hazel: colors.peach,
  jade: colors.mint,
  ice: colors.sky,
  violet: colors.lilac,
  ruby: colors.berry,
};
const backdrops = {
  mist: [colors.pearl, colors.stone],
  dawn: [colors.honey, colors.berry],
  dusk: [colors.berry, colors.lilac],
  lagoon: [colors.mint, colors.ocean],
  orchid: [colors.lilac, colors.sky],
  lava: [colors.peach, colors.ember],
  night: [colors.sky, ink],
} as const;
export type Portrait = { look: DinosaurParts; delighted: boolean };
export const star = 'M0 -14Q2 -2 12 0Q2 2 0 14Q-2 2 -12 0Q-2 -2 0 -14Z';
export const heart = 'M0 10C-21 -3 -7 -15 0 -6C7 -15 21 -3 0 10Z';

export function materials() {
  const id = createUniqueId();
  const key = (name: string) => `dino-${id}-${name}`;
  const url = (name: string) => `url(#${key(name)})`;
  return { key, url };
}
export type Painting = Portrait & { paint: ReturnType<typeof materials> };
function shadow(color: string, tone: string) {
  return `color-mix(in srgb, ${color} calc(var(--dino-shade) * 100%), ${tone})`;
}
/**
 * Defines the portrait clip and gradients. Share one paint instance across the
 * layers of a single SVG.
 */
export function Light(p: Painting): JSX.Element {
  const sky = () => backdrops[p.look.backdrop];
  return (
    <defs>
      <clipPath id={p.paint.key('round')}>
        <circle cx="160" cy="160" r="159" />
      </clipPath>
      <linearGradient id={p.paint.key('sky')} x2=".48" y2="1">
        <stop offset="0" stop-color={sky()[0]} />
        <stop offset="1" stop-color={shadow(sky()[1], sky()[0])} />
      </linearGradient>
      <linearGradient id={p.paint.key('eye')} x2="0" y2="1">
        <stop offset="0" stop-color={shadow(ink, iris[p.look.eyes])} />
        <stop offset="1" stop-color={iris[p.look.eyes]} />
      </linearGradient>
      <radialGradient id={p.paint.key('shade')} cx=".32" cy=".18" r=".87">
        <stop offset="0" stop-color={white} />
        <stop
          offset={p.look.style === 'soft' ? 0.81 : 0.46}
          stop-color={white}
          stop-opacity="0"
        />
        <stop
          offset="1"
          stop-color={shadow(ink, white)}
          stop-opacity="calc(.52 * var(--dino-shade))"
        />
      </radialGradient>
      <radialGradient id={p.paint.key('pearl')} cx=".35" cy=".1" r=".93">
        <stop offset="0" stop-color={white} />
        <stop
          offset="1"
          stop-color={white}
          stop-opacity="calc(.4 * var(--dino-crown))"
        />
      </radialGradient>
      <radialGradient id={p.paint.key('blush')}>
        <stop offset="0" stop-color={colors.berry} />
        <stop offset="1" stop-color={colors.berry} stop-opacity="0" />
      </radialGradient>
    </defs>
  );
}
/**
 * Fills and outlines an SVG path, then shades it with the gradient defined by
 * Light in the same portrait.
 */
export function Enamel(p: {
  paint: Painting['paint'];
  d: string;
  fill: string;
  stroke?: string;
  width?: number;
}): JSX.Element {
  return (
    <>
      <path
        d={p.d}
        fill={p.fill}
        stroke={p.stroke ?? ink}
        stroke-width={p.width ?? 4}
      />
      <path d={p.d} fill={p.paint.url('shade')} stroke="none" opacity=".32" />
    </>
  );
}
/**
 * Paints the selected sky behind the dinosaur. Render this layer inside the
 * round clip defined by Light.
 */
export function Backdrop(p: Painting): JSX.Element {
  return (
    <>
      <circle cx="160" cy="160" r="160" fill={p.paint.url('sky')} />
      <circle
        cx="160"
        cy="160"
        r="160"
        fill={white}
        opacity={
          p.look.style === 'soft'
            ? '.43'
            : p.look.style === 'bold'
              ? '0'
              : '.22'
        }
      />
      <circle
        cx="160"
        cy="161"
        r="135"
        fill="none"
        stroke={white}
        stroke-width="2"
        opacity=".23"
      />
      <For
        each={[
          'translate(55 78) scale(.72)',
          'translate(281 210) scale(.8)',
          'translate(24 171) scale(.4)',
          'translate(253 71) scale(.48)',
        ]}
      >
        {(transform) => (
          <path transform={transform} d={star} fill={white} opacity=".87" />
        )}
      </For>
    </>
  );
}
