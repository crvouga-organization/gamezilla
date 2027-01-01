import { t } from '@lingui/core/macro';
import { assert } from '@platform/assert-shared/singleton';
import { createMemo } from 'solid-js';

/** Plots the selected pawn’s lead over its nearest rival, from start to current position. */
export function RouteChart(props: { name: string; leads: readonly number[] }) {
  const plot = createMemo(() => {
    const scale = Math.max(1, ...props.leads.map(Math.abs));
    const last = Math.max(1, props.leads.length - 1);
    assert.positive(scale, 'route chart vertical scale must be positive');
    assert.positive(last, 'route chart horizontal span must be positive');
    const coords: string[] = [];
    let current = 20;
    for (const [i, value] of props.leads.entries()) {
      current = 20 - (value * 18) / scale;
      coords.push(`${(i * 300) / last},${current}`);
    }
    return { points: coords.join(' '), current };
  });
  const values = () => props.leads.join(', ');
  return (
    <svg
      role="img"
      aria-label={t`Lead in steps for ${props.name}, from the start through each move. ${values()}`}
      viewBox="-3 -3 306 46"
      width="100%"
      height="40"
      data-testid="route-chart"
    >
      <path
        d="M0 20H300"
        stroke="currentColor"
        stroke-dasharray="3 3"
        opacity="0.5"
      />
      <polyline
        points={plot().points}
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linejoin="round"
      />
      <circle cx="300" cy={plot().current} r="3" fill="currentColor" />
    </svg>
  );
}
