import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch } from 'solid-js';
import {
  Backdrop,
  colors,
  Enamel,
  heart,
  ink,
  Light,
  materials,
  type Painting,
  type Portrait,
  star,
  white,
} from './create-icon';
import { idle, type Performance } from './performance';
import { Paws, Shadow, Torso } from './svg-body';
import {
  headTransform,
  scaleAt,
  snoutTransform,
  stillPose,
  tune,
} from './svg-pose';
import { Collar, Delight, Headwear, Toy } from './wardrobe';

const ridges = {
  triceratops:
    'M53 132C14 98 39 57 81 69C68 17 128 9 153 41C183 -4 236 24 228 59C274 38 301 81 274 113C318 117 307 180 273 181Q294 230 231 244L134 161Z',
  stegosaurus:
    'M72 92L67 52L106 27L131 59L156 10L197 26L199 61L242 36L267 71L246 101L291 97L304 145L268 165L298 190L282 232L239 234L257 273L203 291Z',
  dragon:
    'M75 99Q41 70 56 21Q82 67 125 63L203 93Q257 63 265 15Q284 97 245 114L303 99L270 144L303 164L251 183L285 208L215 243Z',
  brontosaurus:
    'M164 95Q203 15 217 55L217 87Q272 66 256 116L233 143Q283 145 264 179L235 207Q266 237 234 251Z',
  raptor:
    'M82 87Q121 31 247 22L216 54L297 42L251 91L306 98L258 135L291 153L237 187L261 216L216 240Z',
  rex: 'M117 76Q160 9 188 42L197 66Q245 40 244 83L236 108Q286 102 262 152Q296 164 256 201Q275 227 215 241Z',
};
function Crest(p: Painting): JSX.Element {
  const ridge = () => ridges[p.look.species];
  return (
    <g transform={scaleAt(150, 145, 1 + tune(p.look, 'crestSize') * 0.035)}>
      <Enamel paint={p.paint} d={ridge()} fill={colors[p.look.accent]} />
      <path d={ridge()} stroke="none" fill={white} opacity=".16" />
      <Show when={p.look.species === 'triceratops'}>
        <path
          d="M66 91L145 159L104 43L158 143L190 44L181 156L261 89L207 168L279 148L205 205Z"
          stroke="none"
          fill={white}
          opacity=".46"
        />
      </Show>
    </g>
  );
}

function Iris(p: {
  paint: Painting['paint'];
  fierce: boolean;
  soft: boolean;
}): JSX.Element {
  return (
    <>
      <Show
        when={p.fierce}
        fallback={<ellipse rx="20" ry="25" fill={ink} stroke="none" />}
      >
        <path
          d="M-24 -6Q-1 -7 29 -23Q24 29 -11 18Q-24 13 -24 -6Z"
          fill={white}
          stroke-width="4.5"
        />
      </Show>
      <g transform={p.fierce ? 'translate(-4 2) scale(.76 .67)' : undefined}>
        <ellipse rx="17" ry="22" fill={p.paint.url('eye')} stroke="none" />
        <path
          d="M-14 9Q1 22 14 8Q6 29 -9 18Z"
          fill={white}
          stroke="none"
          opacity=".32"
        />
        <ellipse cx="-2" cy="-3" rx="12" ry="17" fill={ink} stroke="none" />
        <circle cx="-7" cy="-10" r="6" fill={white} stroke="none" />
        <circle cx="7" cy="5" r="3" fill={white} stroke="none" />
        <Show when={p.soft}>
          <path
            d={star}
            transform="translate(-6 12) scale(.38)"
            stroke="none"
            fill={white}
          />
        </Show>
      </g>
    </>
  );
}
function Brow(p: Painting & { near: boolean; fierce: boolean }): JSX.Element {
  const high = () => p.near && p.look.expression === 'curious';
  const y = () =>
    (p.fierce ? -13 : high() ? -42 : -34) - tune(p.look, 'browHeight') * 2.1;
  const angle = () =>
    (p.fierce ? -19 : high() ? -15 : 7) - tune(p.look, 'browAngle') * 4.8;
  return (
    <path
      d={p.fierce ? 'M-23 0Q-1 1 31 -1' : 'M-10 0Q-1 -7 11 0'}
      transform={`translate(0 ${y()}) rotate(${angle()})`}
      stroke-width={p.fierce ? 8 : 5}
      opacity={p.fierce ? 1 : 0.68}
      fill="none"
    />
  );
}
function Eye(p: Painting & { near: boolean }): JSX.Element {
  const soft = () => p.look.style === 'soft';
  const fierce = () =>
    p.look.style === 'bold' || (!soft() && p.look.expression === 'fierce');
  const closed = () =>
    p.delighted ||
    p.look.expression === 'excited' ||
    p.look.expression === 'sleepy' ||
    (p.near && p.look.expression === 'wink');
  const scale = () =>
    (soft() ? 1.21 : fierce() ? 0.92 : 1) *
    (1 + tune(p.look, 'eyeSize') * 0.063);
  const position = () => {
    const gap = tune(p.look, 'eyeGap') * 3;
    const x = p.near ? 195 + gap : 90 - gap;
    const y = (p.near ? 145 : 133) - tune(p.look, 'eyeHeight') * 2.35;
    const size = p.near ? scale() : scale() * 0.84;
    return `translate(${x} ${y}) scale(${p.near ? size : -size} ${size})`;
  };
  return (
    <g transform={position()}>
      <Show
        when={!closed()}
        fallback={
          <path
            d={
              !p.delighted && p.look.expression === 'sleepy'
                ? 'M-17 0Q0 11 19 -2'
                : 'M-16 2Q-2 -17 17 0'
            }
            fill="none"
            stroke-width="6"
          />
        }
      >
        <g transform={`rotate(${tune(p.look, 'eyeTilt') * -5.6})`}>
          <Iris paint={p.paint} fierce={fierce()} soft={soft()} />
        </g>
        <Brow {...p} fierce={fierce()} />
      </Show>
    </g>
  );
}

function Markings(p: Painting): JSX.Element {
  return (
    <g stroke="none" fill={colors[p.look.accent]}>
      <Switch>
        <Match when={p.look.markings === 'dots'}>
          <circle cx="115" cy="100" r="5" />
          <circle cx="134" cy="90" r="8" />
          <circle cx="153" cy="98" r="5" />
          <circle cx="231" cy="176" r="4" />
          <circle cx="224" cy="186" r="3" />
        </Match>
        <Match when={p.look.markings === 'stripes'}>
          <path d="M95 72Q132 144 110 65L123 62Q147 138 143 59L158 59Q156 124 176 61Q133 54 95 72ZM251 148L223 179L252 167L235 195L250 182Z" />
        </Match>
        <Match when={p.look.markings === 'stars'}>
          <path d={star} transform="translate(128 92)" />
          <path d={star} transform="translate(152 81) scale(.55)" />
        </Match>
        <Match when={p.look.markings === 'heartPatch'}>
          <path
            d={heart}
            transform="translate(130 94) scale(1.38) rotate(-12)"
          />
        </Match>
        <Match when={p.look.markings === 'scars'}>
          <path d="M213 93L208 119L200 122ZM224 90L213 114L217 115ZM189 177L198 175L179 209ZM205 175L211 173L191 206Z" />
        </Match>
      </Switch>
    </g>
  );
}

function Smile(p: Painting): JSX.Element {
  const fang = () =>
    p.look.style === 'bold' ||
    p.look.species === 'raptor' ||
    p.look.species === 'dragon';
  return (
    <Switch
      fallback={
        <path d="M62 218Q100 228 146 214" fill="none" stroke-width="4.5" />
      }
    >
      <Match when={p.delighted || p.look.expression === 'excited'}>
        <path d="M63 209Q108 222 162 201Q125 270 63 209Z" fill={ink} />
        <path
          d="M89 224Q115 216 137 226Q113 244 89 224Z"
          fill={colors.berry}
          stroke="none"
        />
        <path
          d="M76 214L86 225L94 216M137 211L143 219L150 207"
          fill={white}
          stroke="none"
        />
      </Match>
      <Match when={p.look.expression === 'curious'}>
        <ellipse cx="108" cy="220" rx="6" ry="7" fill={ink} />
      </Match>
      <Match when={fang() || p.look.expression === 'fierce'}>
        <path d="M60 217Q110 232 173 196" fill="none" stroke-width="5" />
        <path
          d="M135 214Q139 235 149 207M81 221L88 230L94 221"
          fill={white}
          stroke-width="3"
        />
      </Match>
      <Match when={p.look.expression !== 'calm'}>
        <path
          d="M71 216Q99 239 145 210M141 207Q146 206 149 212"
          stroke-width="5"
          fill="none"
        />
      </Match>
    </Switch>
  );
}

function Muzzle(p: Painting): JSX.Element {
  const soft = () => p.look.style === 'soft';
  const nose = () =>
    soft()
      ? 'M38 196Q38 168 93 164Q167 155 174 200Q168 247 102 244Q31 236 38 196Z'
      : p.look.style === 'bold'
        ? 'M32 182Q35 159 65 158L120 155Q155 155 177 188Q191 207 173 225Q137 255 74 237Q26 227 32 182Z'
        : 'M33 184Q41 161 86 160Q170 149 185 201Q183 224 155 239Q119 257 58 231Q22 216 33 184Z';
  return (
    <g transform={snoutTransform(p.look)}>
      <path d={nose()} fill={colors[p.look.body]} stroke-width="4.5" />
      <path
        d={nose()}
        fill={colors.pearl}
        opacity={soft() ? 0.51 : 0.34}
        stroke="none"
      />
      <path
        d={nose()}
        fill={p.paint.url('pearl')}
        opacity=".38"
        stroke="none"
      />
      <path
        d="M59 180Q66 174 78 174M86 173h4"
        stroke={white}
        opacity=".85"
        stroke-width="5"
        fill="none"
      />
      <g fill={ink} stroke="none" opacity=".79">
        <ellipse
          cx="66"
          cy="195"
          rx="4.3"
          ry="6.5"
          transform="rotate(-36 66 195)"
        />
        <ellipse
          cx="112"
          cy="188"
          rx="5"
          ry="7"
          transform="rotate(32 112 188)"
        />
      </g>
      <Show when={p.look.species === 'triceratops'}>
        <Enamel
          paint={p.paint}
          fill={colors.pearl}
          d="M53 167Q49 155 54 141Q69 152 75 165Q65 177 53 167Z"
          width={3.5}
        />
      </Show>
      <Smile {...p} />
    </g>
  );
}

function Horns(p: Painting): JSX.Element {
  const raptor = () => p.look.species === 'raptor';
  const horns = () =>
    p.look.hat === 'horns' ||
    ['triceratops', 'dragon', 'raptor'].includes(p.look.species);
  const size = () => 1 + tune(p.look, 'hornSize') * 0.075;
  return (
    <>
      <Show when={horns()}>
        <g transform={scaleAt(148, 94, 1, size())}>
          <Enamel
            paint={p.paint}
            fill={
              raptor() && p.look.hat !== 'horns'
                ? colors[p.look.accent]
                : colors.pearl
            }
            d={
              raptor()
                ? 'M78 101Q82 72 116 56L99 95Q88 104 78 101ZM188 81L264 53Q246 99 211 103Q190 101 188 81Z'
                : 'M76 100Q54 92 57 48Q70 73 96 87Q94 101 76 100ZM188 85Q225 68 234 35Q241 93 209 104Q188 101 188 85Z'
            }
          />
        </g>
      </Show>
      <Show when={p.look.species === 'dragon'}>
        <Enamel
          paint={p.paint}
          fill={colors[p.look.accent]}
          d="M226 137Q250 113 286 113Q277 149 241 159Z"
        />
        <path d="M242 142L272 123" stroke-width="3.5" />
      </Show>
    </>
  );
}
function Blush(p: Painting): JSX.Element {
  return (
    <>
      <ellipse
        cx="205"
        cy="192"
        rx="35"
        ry="19"
        fill={p.paint.url('blush')}
        opacity=".74"
        stroke="none"
      />
      <path
        d="M201 189l-4 7M213 187l-4 7M225 185l-4 7"
        stroke={white}
        opacity=".76"
        stroke-width="3"
      />
    </>
  );
}
function Head(p: Painting): JSX.Element {
  const soft = () => p.look.style === 'soft';
  const shape = () =>
    soft()
      ? 'M44 157C42 78 89 56 146 56C218 54 259 105 257 162C274 203 231 247 163 252C69 257 19 207 44 157Z'
      : p.look.style === 'bold'
        ? 'M48 170Q45 106 77 80Q112 47 170 57C227 65 260 97 260 148Q268 207 221 231Q171 259 113 243Q58 233 48 170Z'
        : 'M47 160C44 93 88 56 153 55C225 54 264 110 254 174Q248 238 161 251Q52 252 47 160Z';
  return (
    <>
      <Enamel
        paint={p.paint}
        d={shape()}
        fill={colors[p.look.body]}
        width={5}
      />
      <path
        d="M111 232Q230 245 250 149Q254 211 204 234Q153 256 111 232Z"
        fill={ink}
        opacity=".12"
        stroke="none"
      />
      <path
        d="M158 231Q193 235 233 195Q216 241 155 246Z"
        fill={white}
        opacity=".3"
        stroke="none"
      />
      <Markings {...p} />
      <path
        d="M76 101Q90 78 117 73M128 70l5 -1"
        fill="none"
        stroke={white}
        opacity=".55"
        stroke-width="6"
      />
      <Horns {...p} />
      <Show when={soft() || p.delighted}>
        <Blush {...p} />
      </Show>
      <Eye {...p} near={false} />
      <Eye {...p} near />
      <Muzzle {...p} />
      <Headwear {...p} />
    </>
  );
}

function Shoulders(p: Painting): JSX.Element {
  return (
    <g transform={scaleAt(160, 246, 1 + tune(p.look, 'build') * 0.037, 1)}>
      <Enamel
        paint={p.paint}
        fill={colors[p.look.body]}
        d="M75 335Q83 289 122 254L119 178L221 178Q206 252 268 293L296 339Z"
      />
      <path
        d="M94 330Q98 281 133 244L180 245Q141 277 169 336Z"
        fill={white}
        opacity=".55"
        stroke="none"
      />
      <Collar {...p} />
    </g>
  );
}

type Artwork = Portrait & {
  cue?: Performance | undefined;
  fullBody?: boolean | undefined;
};
/**
 * Draws inside a 320 × 320 SVG. Set fullBody to include the pose, feet and
 * tail in the circular portrait.
 */
export function DinosaurArtwork(p: Artwork): JSX.Element {
  const paint = materials();
  const pose = createMemo(() => stillPose(p.look, p.cue ?? idle));
  const resting = () => p.fullBody && pose().action === 'rest';
  const face = () =>
    resting() ? { ...p.look, expression: 'sleepy' as const } : p.look;
  return (
    <>
      <Light {...p} paint={paint} />
      <g clip-path={paint.url('round')}>
        <Backdrop {...p} paint={paint} />
        <Show when={p.fullBody}>
          <Shadow />
        </Show>
        <g
          stroke={ink}
          stroke-width="4"
          stroke-linejoin="round"
          stroke-linecap="round"
          transform={p.fullBody ? pose().transform : undefined}
        >
          <Show when={p.fullBody} fallback={<Shoulders {...p} paint={paint} />}>
            <Torso {...p} paint={paint} pose={pose()} />
          </Show>
          <g transform={headTransform(p.look, p.fullBody ? pose() : undefined)}>
            <Crest {...p} paint={paint} />
            <Head
              look={face()}
              delighted={p.delighted && !resting()}
              paint={paint}
            />
          </g>
          <Show when={p.fullBody} fallback={<Toy {...p} paint={paint} />}>
            <Paws {...p} paint={paint} pose={pose()} />
          </Show>
          <Show when={p.delighted}>
            <Delight />
          </Show>
        </g>
        <circle
          cx="160"
          cy="160"
          r="156"
          fill="none"
          stroke={white}
          opacity=".29"
          stroke-width="6"
        />
      </g>
    </>
  );
}
