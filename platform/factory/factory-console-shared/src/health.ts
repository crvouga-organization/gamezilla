import { enabledSetting, type Overview } from './overview';
import { isActive, runDuration } from './runs';
import { relativeTime } from './time-text';

export type FactoryHealth = 'loading' | 'paused' | 'off' | 'running' | 'idle';

export function factoryHealth(overview: Overview | undefined): FactoryHealth {
  if (!overview) return 'loading';
  if (overview.status?.paused) return 'paused';
  if (enabledSetting(overview)?.value === 'false') return 'off';
  const latest = overview.factoryRuns?.[0];
  return latest && isActive(latest) ? 'running' : 'idle';
}

export type StatusSummary = {
  readonly title: string;
  readonly detail: string;
};

function pausedSummary(overview: Overview): StatusSummary {
  const by = (overview.status?.pauses ?? [])
    .map((pause) => `#${pause.id}`)
    .join(', ');
  return {
    title: 'The factory is paused',
    detail: `${by ? `Paused by ${by}. ` : ''}No work is taken and nothing merges until it is resumed.`,
  };
}

function latestRunText(overview: Overview, now: number): string {
  const latest = overview.factoryRuns?.[0];
  if (!latest) return 'No runs yet.';
  const started = relativeTime(latest.createdAt, now);
  return isActive(latest)
    ? `The current run started ${started}.`
    : `The last run started ${started} and took ${runDuration(latest, now)}.`;
}

const TITLES = {
  waiting: 'A run is queued',
  running: 'A run is in progress',
  ready: 'The factory is ready',
} as const;

function runningTitle(
  overview: Overview,
  health: FactoryHealth
): keyof typeof TITLES {
  if (health !== 'running') return 'ready';
  return overview.factoryRuns?.[0]?.phase === 'waiting' ? 'waiting' : 'running';
}

export function statusSummary(overview: Overview, now: number): StatusSummary {
  const health = factoryHealth(overview);
  if (health === 'paused') return pausedSummary(overview);
  if (health === 'off')
    return {
      title: 'The factory is off',
      detail: 'Turn it on in Settings to take work and merge again.',
    };
  return {
    title: TITLES[runningTitle(overview, health)],
    detail: latestRunText(overview, now),
  };
}
