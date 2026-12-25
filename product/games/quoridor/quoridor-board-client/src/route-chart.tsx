import { t } from '@lingui/core/macro';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { createMemo } from 'solid-js';

/** Plots South’s signed lead in steps, in move order, against a tied-race baseline. */
export function RouteChart(props: { leads: readonly number[] }) {
  const points = createMemo(() => {
    const scale = Math.max(1, ...props.leads.map(Math.abs));
    const last = Math.max(1, props.leads.length - 1);
    assert.positive(scale, 'route chart vertical scale must be positive');
    assert.positive(last, 'route chart horizontal span must be positive');
    const coords: string[] = [];
    for (const [i, value] of props.leads.entries()) {
      coords.push(`${(i * 300) / last},${20 - (value * 18) / scale}`);
    }
    return coords.join(' ');
  });
  const values = () => props.leads.join(', ');
  return (
    <svg
      role="img"
      aria-label={t`South’s lead in steps from the start after each move: ${values()}`}
      viewBox="0 0 300 40"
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
        points={points()}
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linejoin="round"
      />
    </svg>
  );
}
