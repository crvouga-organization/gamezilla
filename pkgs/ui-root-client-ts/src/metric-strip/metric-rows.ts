export const METRIC_MAX_ACROSS = 6;

export type MetricRows = {
  readonly units: number;
  readonly span: (index: number) => number;
};

function lcm(a: number, b: number): number {
  for (let times = 1; times < b; times += 1) {
    if ((a * times) % b === 0) return a * times;
  }
  return a * b;
}

export function metricRows(count: number, across: number): MetricRows {
  if (count <= 0) return { units: 1, span: () => 1 };
  const rows = Math.ceil(count / Math.max(1, Math.min(across, count)));
  const perRow = Math.ceil(count / rows);
  const last = count - perRow * (rows - 1);
  const units = lcm(perRow, last);
  return {
    units,
    span: (index) => (index >= count - last ? units / last : units / perRow),
  };
}
