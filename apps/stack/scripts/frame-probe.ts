// @io-wall-ok process filesystem network environment timers
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
const root = join(import.meta.dirname, '..');
const { chromium } = createRequire(join(root, '../../product/developer-tools/storybook-harness/package.json'))('@playwright/test');
if (!process.env['DIST']) { const built = Bun.spawnSync(['bunx', 'vite', 'build', '--outDir', join(root, 'dist-now')], { cwd: root, stdout: 'ignore', stderr: 'inherit' }); if (built.exitCode !== 0) process.exit(1); }
const now = process.env['DIST'] ?? join(root, 'dist-now');
const variants: [string, string][] = [['now', now]];
const html = readFileSync(join(now, 'index.html'), 'utf8');
const loop = 'if(fs)fs.textContent=fs.textContent.replace(/font-display:\\s*optional/g,"font-display:block");document.fonts.forEach(function(f){loading.push(f.load());});';
const variant = (name: string, text: string) => { const dir = join(root, `dist-${name}`); rmSync(dir, { recursive: true, force: true }); cpSync(now, dir, { recursive: true }); writeFileSync(join(dir, 'index.html'), text); variants.push([name, dir]); };
const made = 'if(fs){[].forEach.call(fs.sheet.cssRules,function(rule){var of=function(name){return rule.style.getPropertyValue(name);},f=new FontFace(of("font-family").replace(/["\']/g,""),of("src"),{style:of("font-style")||"normal",weight:of("font-weight")||"normal",unicodeRange:of("unicode-range")||"U+0-10FFFF",display:"block"});document.fonts.add(f);loading.push(f.load());});fs.remove();}';
if (html.includes(loop)) variant('made', html.replace(loop, () => made));
const servers = variants.map(([name, dir], index) => ({ name, port: 4400 + index, server: Bun.spawn(['node', join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', dir, '--port', String(4400 + index), '--strictPort', '--bypass-lock', '--host', '127.0.0.1'], { cwd: root, stdout: 'ignore', stderr: 'inherit' }) }));
for (const { port } of servers) for (let i = 0; i < 100; i += 1) { try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break; } catch {} await Bun.sleep(100); }
const lengths = new Map<string, number[]>();
for (let round = 1; round <= Number(process.env['ROUNDS'] ?? 6); round += 1) for (const { name, port } of servers) {
  const browser = await chromium.launch({ executablePath: process.env['BUN_CHROME_PATH'], args: ['--headless=new'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 757 }, serviceWorkers: 'block' }); const page = await context.newPage();
  await page.addInitScript(() => { const w = window as any; w.__l = []; new PerformanceObserver((l) => { for (const e of l.getEntries() as any[]) w.__l.push([Math.round(e.startTime), Math.round(e.duration), Math.round(e.blockingDuration), Math.round(e.renderStart ? e.startTime + e.duration - e.renderStart : 0), Math.round(e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0), e.scripts.map((s: any) => `${Math.round(s.duration)} ${s.invoker}`.slice(0, 40)).join(' + ')]); }).observe({ type: 'long-animation-frame', buffered: true }); new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__l.push([Math.round(e.startTime), e.name]); }).observe({ type: 'paint', buffered: true }); });
  const cdp = await context.newCDPSession(page); const events: any[] = []; cdp.on('Tracing.dataCollected', (e: any) => { events.push(...e.value); });
  const traced = round % 2 === 0;
  if (traced) await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink', 'cc', 'v8', 'loading', 'blink.user_timing', 'fonts', 'skia', 'disabled-by-default-skia', 'disabled-by-default-skia.shaders', 'browser', 'content', 'renderer', 'disabled-by-default-blink.debug.layout', 'disabled-by-default-blink.debug', 'gpu', 'disabled-by-default-ipc.flow', 'toplevel', 'ipc', 'mojom', '__metadata'] } });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'commit' }); await page.waitForTimeout(1200);
  const seen = (await page.evaluate(() => (window as any).__l)) as (number | string)[][];
  const frames = seen.filter((l) => l.length > 2 && Number(l[0]) < 1000); lengths.set(name, [...(lengths.get(name) ?? []), Math.max(0, ...frames.filter((l) => Number(l[0]) < 300).map((l) => Number(l[1])))]);
  console.log(`PROBE ${name} ${traced ? 'traced' : 'plain'} ${seen.filter((l) => l.length === 2).map((l) => `${l[1]} ${l[0]}`).join(', ')} | frames ${frames.map((l) => `${l[1]}ms@${l[0]} b${l[2]} r${l[3]} sl${l[4]} [${l[5]}]`).join('  ')}`);
  if (traced) {
    const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r)); await cdp.send('Tracing.end'); await done;
    const nav = events.filter((e) => e.name === 'navigationStart' && String(e.args?.data?.documentLoaderURL ?? '').startsWith('http')).at(-1);
    if (nav) {
      const own = events.filter((e) => e.pid === nav.pid && e.tid === nav.tid && e.ph === 'X').sort((a, b) => a.ts - b.ts || b.dur - a.dur);
      const tops = own.filter((e) => (e.name === 'ThreadControllerImpl::RunTask' || e.name === 'RunTask') && e.dur > 8000 && e.ts - nav.ts < 450000);
      for (const t of tops) { const inside = own.filter((e) => e.ts >= t.ts && e.ts + e.dur <= t.ts + t.dur && e !== t && e.name !== 'RunTask' && e.name !== 'ThreadControllerImpl::RunTask'); const stack: any[] = []; const self = new Map<string, number>(); for (const e of inside) { while (stack.length && stack.at(-1).ts + stack.at(-1).dur <= e.ts) stack.pop(); e.self = e.dur; if (stack.length) stack.at(-1).self -= e.dur; stack.push(e); } for (const e of inside) self.set(e.name, (self.get(e.name) ?? 0) + e.self / 1000); const cpu = t.tdur ? ` (ran ${(t.tdur / 1000).toFixed(0)})` : ''; const tree: string[] = []; if (t.dur > 60000) { const open: any[] = []; const same = new Map<string, [number, number]>(); for (const e of inside) { while (open.length && open.at(-1).ts + open.at(-1).dur <= e.ts) open.pop(); if (e.dur >= 2500) tree.push(`PROBE     ${'  '.repeat(open.length)}${(e.dur / 1000).toFixed(1)} ${e.name} ${JSON.stringify(e.args ?? {}).slice(0, 170)}`); const s = same.get(e.name) ?? [0, 0]; same.set(e.name, [s[0] + 1, s[1] + e.self / 1000]); open.push(e); } tree.push(`PROBE     counts ${[...same].sort((a, b) => b[1][1] - a[1][1]).slice(0, 14).map(([k, [n, ms]]) => `${k} ×${n} ${ms.toFixed(1)}`).join(' | ')}`); } console.log(`PROBE   task at ${((t.ts - nav.ts) / 1000).toFixed(0)}: ${(t.dur / 1000).toFixed(0)} ms${cpu} ${[...self].sort((a, b) => b[1] - a[1]).filter(([, v]) => v >= 1).slice(0, 12).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', ')}`); for (const l of tree.slice(0, 60)) console.log(l); }
    }
  }
  await browser.close();
}
for (const [name, all] of lengths) console.log(`PROBE longest early frame ${name}: ${all.join(' ')}`);
for (const { server } of servers) server.kill();
process.exit(0);
