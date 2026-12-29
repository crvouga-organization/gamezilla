// trial only: names the code that ran in every long frame
type View = { readonly cdp: (method: string, params?: Record<string, unknown>) => Promise<unknown> };
type Frame = { readonly atMs: number; readonly durationMs: number; readonly blockingMs: number; readonly renderMs: number; readonly url: string };
type Call = { functionName: string; url: string; lineNumber: number };
type Node = { id: number; callFrame: Call; children?: number[] };
type Profile = { nodes: Node[]; startTime: number; samples: number[]; timeDeltas: number[] };
const texts = new Map<string, Promise<string[]>>();
const lines = (url: string): Promise<string[]> => {
  let text = texts.get(url);
  if (text === undefined) { text = fetch(url).then(async (r) => (await r.text()).split('\n')).catch(() => []); texts.set(url, text); }
  return text;
};
async function moduleOf(call: Call): Promise<string> {
  if (!call.url.startsWith('http')) return call.url;
  const all = await lines(call.url);
  for (let at = Math.min(call.lineNumber, all.length - 1); at >= 0; at -= 1) {
    const found = /^\s*\/\/#region (\S+)/.exec(all[at] ?? '');
    if (found) return (found[1] ?? '').replace(/^(\.\.\/)+/, '').replace(/^.*node_modules\//, 'npm:');
  }
  return call.url.replace(/^.*\/assets\//, '').slice(0, 40);
}
export async function profileFrames(view: View) {
  await view.cdp('Performance.enable');
  await view.cdp('Profiler.enable');
  await view.cdp('Profiler.setSamplingInterval', { interval: 1000 });
  await view.cdp('Profiler.start');
  const cpu = Number(process.env['HARNESS_CPU'] ?? CPU);
  if (cpu > 1) await view.cdp('Emulation.setCPUThrottlingRate', { rate: cpu });
  type Part = { frame: Frame; origin: number; profile: Profile };
  const parts: Promise<Part>[] = [];
  let turn: Promise<unknown> = Promise.resolve();
  return {
    seen(frame: Frame): void {
      if (frame.durationMs < 60 || frame.blockingMs < 15) return;
      const part = turn.then(async () => {
        const { profile } = (await view.cdp('Profiler.stop')) as { profile: Profile };
        const { metrics } = (await view.cdp('Performance.getMetrics')) as { metrics: { name: string; value: number }[] };
        await view.cdp('Profiler.start');
        return { frame, profile, origin: (metrics.find((one) => one.name === 'NavigationStart')?.value ?? 0) * 1e6 };
      });
      turn = part.catch(() => view.cdp('Profiler.enable').then(() => view.cdp('Profiler.start')).catch(() => undefined));
      parts.push(part);
    },
    async finish(report: (text: string) => void, wholeAbove = 60): Promise<void> {
      for (const each of parts) {
        const got = await each.catch((error: unknown) => { report('[frame] lost: ' + String(error).slice(0, 100)); return null; });
        if (got !== null) await describe(got, report, wholeAbove);
      }
    },
  };
}
async function describe({ frame, origin, profile }: { frame: Frame; origin: number; profile: Profile }, report: (text: string) => void, wholeAbove: number): Promise<void> {
      const byId = new Map(profile.nodes.map((node) => [node.id, node]));
      const parent = new Map<number, number>();
      for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id);
      const times: number[] = [];
      let now = profile.startTime;
      for (const delta of profile.timeDeltas) { now += delta; times.push(now); }
      {
        const from = origin + frame.atMs * 1000, to = from + frame.durationMs * 1000;
        const self = new Map<number, number>();
        let busy = 0;
        for (let at = 0; at < times.length; at += 1) {
          const time = times[at]!;
          if (time < from || time > to) continue;
          const node = byId.get(profile.samples[at]!);
          if (node === undefined || node.callFrame.functionName === '(idle)') continue;
          const ms = Math.min((times[at + 1] ?? time) - time, 5000) / 1000;
          busy += ms;
          self.set(node.id, (self.get(node.id) ?? 0) + ms);
        }
        const head = `[frame] ${frame.durationMs} ms at ${frame.atMs} on ${frame.url.replace(/^https?:\/\/[^/]+/, '').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '#')} blocking ${frame.blockingMs} render ${frame.renderMs} busy ${busy.toFixed(0)}`;
        if (frame.durationMs < wholeAbove) { report(head); return; }
        const total = new Map<number, number>();
        for (const [id, ms] of self) for (let at: number | undefined = id; at !== undefined; at = parent.get(at)) total.set(at, (total.get(at) ?? 0) + ms);
        const flat = new Map<string, number>();
        for (const [id, ms] of self) {
          const call = byId.get(id)!.callFrame;
          const name = `${call.functionName || `(anonymous:${call.lineNumber + 1})`} @${await moduleOf(call)}`;
          flat.set(name, (flat.get(name) ?? 0) + ms);
        }
        const out = [head, `  self: ${[...flat].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([name, ms]) => `${ms.toFixed(1)} ${name}`).join(' | ')}`];
        const walk = async (id: number, depth: number): Promise<void> => {
          if (out.length > 90) return;
          const node = byId.get(id)!;
          const ms = total.get(id) ?? 0;
          const where = await moduleOf(node.callFrame);
          const ours = where !== '' && !/^opening-solid|^extensions/.test(where);
          const kids = (node.children ?? []).filter((child) => (total.get(child) ?? 0) >= 2.5).sort((a, b) => (total.get(b) ?? 0) - (total.get(a) ?? 0));
          const splits = kids.length > 1 || (kids.length === 0) || (total.get(kids[0]!) ?? 0) < ms * 0.75;
          const shown = ours ? node.callFrame.functionName !== '' || splits : splits && ms >= 8;
          if (shown && node.callFrame.functionName !== '(root)') out.push(`${'  '.repeat(Math.min(depth, 24) + 1)}${ms.toFixed(1)} ${node.callFrame.functionName || `(anonymous:${node.callFrame.lineNumber + 1})`} @${where.replace(/-[\w-]{8}\.js/, '')}`);
          for (const child of kids) await walk(child, depth + (shown ? 1 : 0));
        };
        const root = profile.nodes.find((node) => node.callFrame.functionName === '(root)');
        if (root !== undefined) await walk(root.id, 0);
        report(out.join('\n'));
      }
}
const CPU = 1;

export const SCREEN_LOG = `(() => {
  const log = { length: 0, push(line) { this.length += 1; globalThis.__reportMainThreadFrame?.(JSON.stringify({ screen: line })); } };
  const parts = { seat: '#game-session-seat-near, [data-testid=game-session-seat-near]', other: '[data-testid=game-session-seat-far], [data-testid^=game-session-seat-other]', status: '[data-testid=game-session-status]', notice: '[data-testid=space-active] [role=status], [data-testid=space-active] [role=alert]', head: '[data-component=GameHeading]', bar: '[data-component=SpaceBar]', control: '[data-testid=space-device-control-status]', join: '[data-testid=space-join-prompt]' };
  const last = {};
  const read = (el, key) => {
    if (!el) return null;
    const buttons = key === 'head' || key === 'bar' ? ' buttons=' + [...el.querySelectorAll('button')].filter((b) => b.getClientRects().length > 0).map((b) => b.id || b.dataset.testid || b.getAttribute('aria-label')).join(',') : '';
    return (el.dataset.control ? el.dataset.control + ' ' : '') + (el.innerText || '').replace(/\\s+/g, ' ').slice(0, 160) + buttons;
  };
  const look = () => {
    if (log.length < 400)
      for (const key in parts) {
        const now = read(document.querySelector(parts[key]), key);
        if (now !== last[key]) { last[key] = now; log.push(Math.round(performance.now()) + ' ' + location.pathname.slice(0, 14) + ' ' + key + ': ' + now); }
      }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
  const name = (at) => at.dataset && at.dataset.testid ? '#' + at.dataset.testid : at.dataset && at.dataset.component ? '[' + at.dataset.component + ']' : at.tagName.toLowerCase();
  const path = (el) => { const out = []; for (let at = el; at && at !== document.body && out.length < 5; at = at.parentElement) out.unshift(name(at)); return out.join(' > '); };
  const words = (el) => (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 90);
  const snap = () => { const next = new Map(); if (document.body) for (const el of document.body.getElementsByTagName('*')) { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) next.set(el, { t: r.top, h: r.height, w: r.width, x: r.left, s: el.childElementCount === 0 ? words(el) : '', p: el.parentElement, n: '' }); } for (const [el, one] of next) one.n = path(el); return next; };
  const shots = []; let changed = true; let jumps = 0;
  new MutationObserver(() => { changed = true; }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  const film = (now) => { const last = shots[shots.length - 1]; shots.push({ now, map: changed || !last ? snap() : last.map }); changed = false; if (shots.length > 6) shots.shift(); requestAnimationFrame(film); };
  requestAnimationFrame(film);
  const r0 = (n) => Math.round(n * 10) / 10;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.hadRecentInput || jumps >= 25) continue;
      let at = -1; for (let i = 0; i < shots.length; i += 1) if (Math.abs(shots[i].now - entry.startTime) < 9 || shots[i].now <= entry.startTime) at = i;
      if (at < 1) continue;
      jumps += 1;
      const was = shots[at - 1].map, is = shots[at].map; const out = [];
      for (const [el, one] of is) if (!was.has(el) && (was.has(one.p) || one.p === document.body)) out.push('came ' + one.n + ' ' + r0(one.x) + ',' + r0(one.t) + ' ' + r0(one.w) + 'x' + r0(one.h) + ' "' + words(el) + '"');
      for (const [el, one] of was) if (!is.has(el) && (is.has(one.p) || one.p === document.body)) out.push('went ' + one.n + ' ' + r0(one.x) + ',' + r0(one.t) + ' ' + r0(one.w) + 'x' + r0(one.h) + ' "' + (one.s || words(el)) + '"');
      for (const [el, one] of is) { const old = was.get(el); if (!old) continue; const dh = one.h - old.h, dw = one.w - old.w; if (Math.abs(dh) < 0.6 && Math.abs(dw) < 0.6) continue; let inner = false; for (const kid of el.children) { const a = is.get(kid), b = was.get(kid); if (!a || !b || Math.abs(a.h - b.h) >= 0.6 || (Math.abs(dh) < 0.6 && Math.abs(a.w - b.w) >= 0.6)) inner = true; } if (!inner) out.push('size ' + one.n + ' ' + r0(old.w) + 'x' + r0(old.h) + ' to ' + r0(one.w) + 'x' + r0(one.h) + ' "' + old.s + '" to "' + words(el) + '"'); }
      globalThis.__reportMainThreadFrame?.(JSON.stringify({ screen: 'JUMP ' + Math.round(entry.startTime) + ' ' + location.pathname.slice(0, 14) + ' value ' + entry.value.toFixed(5) + ' changes ' + out.length }));
      for (const line of out.slice(0, 14)) globalThis.__reportMainThreadFrame?.(JSON.stringify({ screen: '  ' + line }));
    }
  }).observe({ type: 'layout-shift', buffered: true });
})()`;
