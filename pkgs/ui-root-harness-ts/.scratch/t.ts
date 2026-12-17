import { open } from './lib';
const { browser, page, cdp } = await open(undefined, 4);
await page.locator('[data-testid="space-start"]').click(); await page.waitForTimeout(6000);
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
const center = async (id: string) => { const l = page.locator(`[data-testid="${id}"]`).first(); await l.scrollIntoViewIfNeeded(); const b = (await l.boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const; };
const tap = async (id: string, profile = false) => {
  const [x, y] = await center(id); await page.mouse.move(x, y); await page.waitForTimeout(800);
  await page.evaluate(() => { (window as any).__ev = []; });
  await page.mouse.down(); await page.waitForTimeout(90);
  const events: any[] = [];
  if (profile) { cdp.on('Tracing.dataCollected', (e: any) => events.push(...e.value)); await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline', transferMode: 'ReportEvents' }); }
  await page.mouse.up(); await page.waitForTimeout(250);
  if (profile) { const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r)); await cdp.send('Tracing.end'); await done; trace(events); }
  await page.waitForTimeout(1200);
  console.log(id, await page.evaluate(() => (window as any).__ev.map((e: any) => `${e.n}:${e.d}(${Math.round(e.p)})`).join(' ')));
};
function trace(events: any[]) {
  const main = events.find((e) => e.name === 'EventDispatch' && e.args?.data?.type === 'pointerup');
  if (!main) return console.log('no pointerup');
  const xs = events.filter((e) => e.pid === main.pid && e.tid === main.tid && e.ph === 'X' && e.ts >= main.ts - 100 && e.ts < main.ts + 200000).sort((a, b) => a.ts - b.ts);
  for (const e of xs) if (e.dur > 1500) console.log(((e.ts - main.ts) / 1000).toFixed(1).padStart(7), (e.dur / 1000).toFixed(1).padStart(6), e.name, e.args?.data?.type ?? e.args?.data?.functionName ?? '', e.args?.elementCount ?? e.args?.beginData?.dirtyObjects ?? '');
}
function report(label: string, p: any) {
  const byId = new Map<number, any>(p.nodes.map((n: any) => [n.id, n]));
  const parent = new Map<number, number>(); for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const self = new Map<string, number>(), total = new Map<string, number>();
  const name = (n: any) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber + 1}`;
  p.samples.forEach((id: number, i: number) => {
    const dt = (p.timeDeltas[i] ?? 0) / 1000; let n = byId.get(id); const k = name(n);
    if (/idle|^\(program\)/.test(k)) return;
    self.set(k, (self.get(k) ?? 0) + dt);
    const seen = new Set<string>(); while (n) { const nk = name(n); if (!seen.has(nk)) { seen.add(nk); total.set(nk, (total.get(nk) ?? 0) + dt); } n = byId.get(parent.get(n.id)!); }
  });
  const top = (m: Map<string, number>, c: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, c).map(([k, v]) => `  ${v.toFixed(0).padStart(5)} ${k}`).join('\n');
  console.log(`== ${label} self\n${top(self, 20)}\n== total\n${top(total, 70)}`);
}
const which = process.argv[2];
await tap('game-menu-chess'); await tap('game-choice-vs-bot', which === 'start'); await page.waitForTimeout(3000);
if (which === 'move') { await tap('game-session-board-square-e2'); await tap('game-session-board-square-e4'); await page.waitForTimeout(2000); await tap('game-session-board-square-d2'); await tap('game-session-board-square-d4', true); }
await browser.close(); process.exit(0);
