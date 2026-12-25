import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

const tint = 'var(--ui-color-tint)';
const light = 'var(--ui-color-on-primary)';
const gold = 'var(--ui-color-warning)';

function Streak(): JSX.Element {
  return (
    <>
      <path
        fill="var(--ui-color-destructive)"
        d="M135 9C147 33 111 46 120 66Q110 62 108 48C72 99 117 116 140 116C178 116 204 81 169 41Q171 56 161 62C168 35 149 16 135 9Z"
      />
      <path
        fill={gold}
        d="M140 58C141 77 119 81 121 98A20 18 0 0 0 161 98Q161 78 140 58Z"
      />
      <path
        fill={light}
        d="M143 86C142 96 131 98 132 107A9 8 0 0 0 150 107Q150 98 143 86Z"
      />
    </>
  );
}

function Stopwatch(): JSX.Element {
  return (
    <g stroke-linecap="round">
      <path
        d="M140 21V34M131 19H149M171 44L179 36"
        stroke={gold}
        stroke-width="9"
      />
      <circle cx="140" cy="74" r="44" fill={tint} />
      <circle
        cx="140"
        cy="73"
        r="37"
        fill="var(--ui-color-tint-active)"
        stroke={light}
        stroke-width="4"
      />
      <path d="M140 42A31 31 0 0 1 167 89L140 73Z" fill={gold} />
      <path
        d="M140 73L156 51M113 73H117M140 100V96"
        stroke={light}
        stroke-width="5"
      />
      <circle cx="140" cy="73" r="5" fill={light} />
    </g>
  );
}

function RunArt(props: { mode: 'survival' | 'timed' }): JSX.Element {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 280 170"
      width="280"
      class="max-w-full"
    >
      <path
        d="M44 110V119L140 163L236 119V110"
        fill="var(--ui-color-tint-active)"
      />
      <g transform="matrix(24 11 -24 11 140 66)">
        <rect width="4" height="4" fill={tint} />
        <path
          d="M0 0h1v1H0ZM2 0h1v1H2ZM1 1h1v1H1ZM3 1h1v1H3ZM0 2h1v1H0ZM2 2h1v1H2ZM1 3h1v1H1ZM3 3h1v1H3Z"
          fill={light}
          opacity=".48"
        />
      </g>
      <ellipse
        cx="140"
        cy="117"
        rx="36"
        ry="9"
        fill="var(--ui-color-tint-active)"
        opacity=".8"
      />
      <path
        fill={gold}
        d="M76 49Q77 60 86 61Q77 62 76 73Q75 62 66 61Q75 60 76 49ZM208 33L211 40L218 43L211 46L208 53L205 46L198 43L205 40Z"
      />
      <circle cx="201" cy="77" r="4" fill={tint} />
      <circle cx="95" cy="33" r="3" fill={tint} />
      <Show when={props.mode === 'survival'} fallback={<Stopwatch />}>
        <Streak />
      </Show>
    </svg>
  );
}

export function PuzzleRunIntro(props: {
  mode: 'survival' | 'timed';
  goal: JSX.Element;
  guidance: JSX.Element;
}): JSX.Element {
  return (
    <div class="box items-center text-center gap-2">
      <RunArt mode={props.mode} />
      <strong class="text textTitle">{props.goal}</strong>
      <span class="text textBody">{props.guidance}</span>
    </div>
  );
}
