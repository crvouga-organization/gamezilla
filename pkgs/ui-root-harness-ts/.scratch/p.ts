import { open } from './lib';
const { browser, page, cdp } = await open(undefined, 4);
await page.locator('[data-testid="space-start"]').click(); await page.waitForTimeout(6000);
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
const center = async (id: string) => { const l = page.locator(`[data-testid="${id}"]`).first(); await l.scrollIntoViewIfNeeded(); const b = (await l.boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const; };
const tap = async (id: string, profile = false) => {
  const [x, y] = await center(id); await page.mouse.move(x, y); await page.waitForTimeout(800);
  await page.evaluate(() => { (window as any).__ev = []; });
  await page.mouse.down(); await page.waitForTimeout(90);
  if (profile) await cdp.send('Profiler.start');
  await page.mouse.up(); await page.waitForTimeout(400);
  if (profile) { const { profile: p } = await cdp.send('Profiler.stop'); report(id, p as any); }
  await page.waitForTimeout(1200);
  console.log(id, await page.evaluate(() => (window as any).__ev.map((e: any) => `${e.n}:${e.d}(${Math.round(e.p)})`).join(' ')));
};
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
