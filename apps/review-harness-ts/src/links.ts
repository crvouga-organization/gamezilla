import type { Library, Manifest } from '@pkgs/experience-harness-ts/contracts';

export function facets(m: Manifest) {
  const s = m.scenario;
  return {
    feature: s.features,
    walkthrough: [s.title],
    actors: [String(s.actors.length)],
    role: s.actors.map((a) => a.role),
    device: [s.device],
    theme: [s.theme],
    version: [m.version.revision],
    status: [m.status],
    route: s.routes,
    state: s.states,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function hasArray(value: Record<string, unknown>, key: string): boolean {
  return Array.isArray(value[key]);
}

const LIBRARY_ARRAY_KEYS = [
  'runs',
  'coverage',
  'problems',
  'feedback',
] as const;

export function isLibrary(value: unknown): value is Library {
  return (
    isRecord(value) &&
    value['schema'] === 1 &&
    isRecord(value['version']) &&
    LIBRARY_ARRAY_KEYS.every((key) => hasArray(value, key))
  );
}

export function watchLink(m: Manifest, actor: string, at: number) {
  const url = new URL(location.href);
  url.hash = `watch?${String(new URLSearchParams({ run: m.run, actor, at: at.toFixed(3) }))}`;
  return url.href;
}
export function linkedRecording(lib: Library) {
  if (!location.hash.startsWith('#watch?')) return null;
  const query = new URLSearchParams(location.hash.slice(7));
  const m = lib.runs.find((r) =>
    query.has('run')
      ? r.run === query.get('run')
      : r.scenario.id === query.get('scenario') && r.status !== 'running'
  );
  if (!m) return null;
  const step = m.timeline.find((s) => s.id === query.get('step'));
  const actor =
    m.media.find((v) => v.actor === query.get('actor'))?.actor ?? 'all';
  const at =
    step?.start ??
    Math.max(0, Math.min(m.duration, Number(query.get('at')) || 0));
  return { run: m.run, at, actor };
}

export function linkView(view: string) {
  const hash = view === 'screens' || view === 'compare' ? '#' + view : '';
  window.history.replaceState(
    null,
    '',
    location.pathname + location.search + hash
  );
}
