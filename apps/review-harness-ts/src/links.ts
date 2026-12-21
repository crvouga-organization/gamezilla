import type { Library, Manifest } from '@pkgs/experience-harness-ts/contracts';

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
