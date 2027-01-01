import { chromium } from '@playwright/test';
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox'] });
for (const rate of [1, 4]) {
  const p = await b.newPage({ viewport: { width: 900, height: 900 } });
  await p.route('**/@solidjs_web_performance-tracks.js*', async (r) => { const res = await r.fetch(); let t = await res.text();
    const names = [...t.matchAll(/export \{([^}]*)\}/g)].map((m) => m[1]); if (rate === 1) console.log('exports', names.join()); 
    await r.fulfill({ response: res, body: t.replace(/export \{[^}]*\}/, (m) => m) }); });
  await p.addInitScript(() => {
    (performance as any).measure = undefined; (console as any).timeStamp = undefined;
    const w = window as any; w.log = []; w.gap = 0; let t0 = 0, last = '', was = 0;
    const tick = () => { const n = performance.now();
      const all = [...document.querySelectorAll('[data-testid="content-thumbnail"] [data-shown]')] as HTMLElement[];
      if (all.length) { if (t0) w.gap = Math.max(w.gap, n - was); t0 ||= n;
        const line = `drawn ${all.filter((e) => e.childElementCount).length} visible ${all.filter((e) => +getComputedStyle(e).opacity > 0).length}`;
        if (line !== last) { w.log.push(Math.round(n - t0) + 'ms ' + line); last = line; } }
      was = n; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  });
  if (rate > 1) await (await p.context().newCDPSession(p)).send('Emulation.setCPUThrottlingRate', { rate });
  await p.goto('http://127.0.0.1:6199/iframe.html?viewMode=story&id=zz-probe--boards', { waitUntil: 'commit' });
  await p.waitForSelector('[data-shown]', { state: 'attached', timeout: 30000 }).catch(() => console.log('none'));
  await p.waitForTimeout(2500);
  console.log('x' + rate, (await p.evaluate(() => (window as any).log.join(' | ') + ' longest frame ' + Math.round((window as any).gap))));
  if (rate === 1) await p.screenshot({ path: process.argv[2] + '/boards.png' }); await p.close();
}
await b.close();
