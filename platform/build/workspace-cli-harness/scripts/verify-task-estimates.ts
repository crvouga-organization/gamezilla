import { present } from '@platform/assert-shared/present';

function fallbackSeconds(taskId: string): number {
  return /#verify:models(?::\d+){0,2}$/.test(taskId) ? 300 : 60;
}

function taskFamily(id: string): string {
  return id.slice(id.indexOf('#') + 1).replace(/:\d+$/, '');
}

export function createTaskEstimator(costs: Readonly<Record<string, number>>) {
  const samples = new Map<string, number[]>();
  for (const [id, seconds] of Object.entries(costs)) {
    if (!valid(seconds)) continue;
    const family = taskFamily(id);
    const values = samples.get(family) ?? [];
    values.push(seconds);
    samples.set(family, values);
  }
  const medians = new Map(
    [...samples].map(([family, values]) => {
      values.sort((a, b) => a - b);
      return [
        family,
        present(
          values[Math.floor(values.length / 2)],
          'values[Math.floor(values.length / 2)]'
        ),
      ] as const;
    })
  );
  return (taskId: string) => {
    const exact = costs[taskId];
    if (valid(exact))
      return { seconds: exact, durationSource: 'history' as const };
    const median = medians.get(taskFamily(taskId));
    return median === undefined
      ? {
          seconds: fallbackSeconds(taskId),
          durationSource: 'fallback' as const,
        }
      : { seconds: median, durationSource: 'family' as const };
  };
}

export function estimateTask(
  taskId: string,
  costs: Readonly<Record<string, number>>
) {
  const exact = costs[taskId];
  if (valid(exact))
    return { seconds: exact, durationSource: 'history' as const };
  const samples = Object.entries(costs)
    .filter(
      ([id, seconds]) => taskFamily(id) === taskFamily(taskId) && valid(seconds)
    )
    .map(([, seconds]) => seconds)
    .sort((a, b) => a - b);
  if (samples.length)
    return {
      seconds: present(
        samples[Math.floor(samples.length / 2)],
        'samples[Math.floor(samples.length / 2)]'
      ),
      durationSource: 'family' as const,
    };
  return {
    seconds: fallbackSeconds(taskId),
    durationSource: 'fallback' as const,
  };
}
function valid(seconds: number | undefined): seconds is number {
  return seconds !== undefined && Number.isFinite(seconds) && seconds > 0;
}
