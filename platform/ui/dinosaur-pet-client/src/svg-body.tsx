import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { colors, Enamel, ink, type Painting, white } from './create-icon';
import { type Still, scaleAt, tune } from './svg-pose';
import { Collar, Toy } from './wardrobe';

type Body = Painting & { pose: Still };

function Tail(p: Painting): JSX.Element {
  const plated = () => p.look.species === 'stegosaurus';
  const length = () => 1 + tune(p.look, 'tailLength') * 0.045;
  return (
    <g transform={scaleAt(185, 225, length(), 1)}>
      <Enamel
        paint={p.paint}
        d="M190 198Q211 174 224 200Q237 184 243 206Q257 195 259 214L222 238Z"
        fill={colors[p.look.accent]}
      />
      <Show when={plated()}>
        <path
          d="M250 211L253 180L264 207L280 191L266 218Z"
          fill={colors.pearl}
        />
      </Show>
      <Enamel
        paint={p.paint}
        d="M171 199C210 183 237 242 266 191Q277 175 278 193C283 242 224 269 177 253Z"
        fill={colors[p.look.body]}
      />
      <path
        d="M214 247Q247 242 268 213Q257 241 214 247Z"
        fill={white}
        stroke="none"
        opacity=".44"
      />
    </g>
  );
}
function Wings(p: Painting): JSX.Element {
  return (
    <Show when={p.look.species === 'dragon'}>
      <Enamel
        paint={p.paint}
        fill={colors[p.look.accent]}
        d="M108 214Q64 214 32 161Q59 132 122 191ZM180 206Q212 148 274 146Q256 169 260 182Q230 179 209 211Z"
      />
      <path
        d="M55 164L86 189M248 162L214 186"
        fill="none"
        stroke={white}
        opacity=".5"
      />
    </Show>
  );
}
function Feet(p: Body): JSX.Element {
  const stride = () => p.pose.stride;
  return (
    <>
      <g
        transform={`translate(${118 - stride()} ${265 - Math.max(0, stride())}) rotate(${-stride()})`}
      >
        <Foot {...p} />
      </g>
      <g
        transform={`translate(${185 + stride() * 0.5} ${265 + Math.min(0, stride())}) rotate(${stride() * 0.5})`}
      >
        <Foot {...p} />
      </g>
    </>
  );
}
function Foot(p: Painting): JSX.Element {
  return (
    <>
      <Enamel
        paint={p.paint}
        fill={colors[p.look.body]}
        d="M-21 -9C-18 -40 26 -38 24 1Q24 18 6 18H-18Q-40 17 -21 -9Z"
      />
      <path
        d="M-26 11Q-24 3 -18 5M-14 12Q-12 5 -6 7M-2 12Q0 6 6 7"
        fill="none"
        stroke={white}
        stroke-width="5"
        opacity=".73"
      />
    </>
  );
}
function Arm(p: Painting & { angle: number }): JSX.Element {
  return (
    <Show when={p.angle < 75} fallback={<Raised {...p} />}>
      <Enamel
        paint={p.paint}
        fill={colors[p.look.body]}
        d="M12 1C10 -15 -12 -17 -15 1C-16 17 -22 22 -14 32Q-10 39 -4 36Q5 42 9 33Q15 31 13 23Z"
        width={3.5}
      />
      <path
        d="M-9 24L-8 28M0 24L1 29M8 23L8 26"
        fill="none"
        stroke={white}
        stroke-width="4"
        opacity=".65"
      />
    </Show>
  );
}
function Raised(p: Painting): JSX.Element {
  return (
    <>
      <Enamel
        paint={p.paint}
        fill={colors[p.look.body]}
        d="M11 1Q3 -18 -13 0Q-12 16 -20 36Q-22 49 -13 51Q-7 61 0 54Q10 57 12 48Q20 41 12 32Z"
        width={3.5}
      />
      <path
        d="M-12 42L-12 46M-4 45L-4 50M5 43L5 48"
        fill="none"
        stroke={white}
        stroke-width="4"
        opacity=".7"
      />
      <path d="M-21 59Q-6 68 7 63M-10 72L0 72" stroke={white} fill="none" />
    </>
  );
}
/**
 * Positions both arms using the current pose and build. The selected toy
 * follows the right paw.
 */
export function Paws(p: Body): JSX.Element {
  const width = () => 43 + tune(p.look, 'build') * 1.5;
  const y = () => (p.pose.action === 'rest' ? 221 : 210);
  return (
    <>
      <g
        transform={`translate(${150 - width()} ${y()}) rotate(${p.pose.left})`}
      >
        <Arm {...p} angle={p.pose.left} />
      </g>
      <g
        transform={`translate(${150 + width()} ${y()}) scale(-1 1) rotate(${p.pose.right})`}
      >
        <Arm {...p} angle={p.pose.right} />
        <Toy {...p} angle={p.pose.right} />
      </g>
    </>
  );
}
/**
 * Draws the tail, wings, body and feet behind the head. The resting pose
 * shortens the body while keeping the feet grounded.
 */
export function Torso(p: Body): JSX.Element {
  const width = () =>
    1 + (p.look.style === 'bold' ? 0.1 : 0) + tune(p.look, 'build') * 0.04;
  return (
    <>
      <Tail {...p} />
      <Wings {...p} />
      <g
        transform={scaleAt(
          150,
          266,
          width(),
          p.pose.action === 'rest' ? 0.83 : 1
        )}
      >
        <Enamel
          paint={p.paint}
          d="M124 142L182 142C172 187 216 188 207 236C197 285 105 286 97 235C90 197 130 181 124 142Z"
          fill={colors[p.look.body]}
        />
        <path
          d="M137 164H150C145 206 188 200 177 247C170 276 110 264 109 234C107 209 134 196 137 164Z"
          fill={colors.pearl}
          opacity=".78"
          stroke="none"
        />
        <g transform="translate(52 45) scale(.6)">
          <Collar {...p} />
        </g>
      </g>
      <Feet {...p} />
    </>
  );
}
/**
 * Places the ground shadow beneath a full body in the portrait coordinate
 * system. Draw it before the moving layers.
 */
export function Shadow(): JSX.Element {
  return (
    <ellipse
      cx="156"
      cy="282"
      rx="83"
      ry="12"
      fill={ink}
      opacity=".21"
      stroke="none"
    />
  );
}
