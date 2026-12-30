// @io-wall-ok filesystem process

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { renameReplacing } from '@platform/fs-server/rename-replacing';
import { type Browser, type BrowserContext, chromium } from '@playwright/test';
import { runKey } from '@product/experience-harness/artifacts';
import type { Manifest, Scenario } from '@product/experience-harness/contracts';
import type { InputMark } from '@product/experience-harness/input-contracts';
import {
  compose,
  type Mark,
  measure,
  thumbnails,
} from '@product/experience-harness/media';
import { ensureStackIdpAccounts } from '@product/test-world-harness/stack-idp-accounts';
import type { Plan } from '@product/walkthrough-harness/director';
import {
  barrier,
  calendar,
  Director,
  elapsed,
  type Player,
  pause,
  redact,
  slate,
} from '@product/walkthrough-harness/director';
import { createPlayer } from '@product/walkthrough-harness/driver';
import { watchInputs } from '@product/walkthrough-harness/inputs';
import * as z from 'zod';
import { isolated, type Stack, storage } from './environment';
import { saveResult } from './library';
import { version } from './repository';

export type { Plan } from '@product/walkthrough-harness/director';
export type Options = { pace: number; small: boolean; crf: number };
function observe(p: Player, d: Director) {
  p.page.on('pageerror', (e) => d.report('exception', p.id, e.message));
  p.page.on('console', (msg) => {
    const type = msg.type();
    if (type === 'error' || type === 'warning')
      d.report('console', p.id, `[${type}] ${msg.text()}`);
  });
  p.page.on('requestfailed', (req) =>
    d.report(
      'request',
      p.id,
      new URL(req.url()).pathname + ' ' + req.failure()?.errorText
    )
  );
  p.page.on('response', (r) => {
    if (r.status() >= 400)
      d.report('request', p.id, r.status() + ' ' + new URL(r.url()).pathname);
  });
}
const desktop = { width: 1920, height: 1080 };
function viewport(spec: Scenario, small: boolean) {
  return {
    mobile: { width: 390, height: 844 },
    tablet: { width: 820, height: 1180 },
    desktop: small ? { width: 1280, height: 720 } : desktop,
  }[spec.device];
}
async function record(d: Director, plan: Plan, opts: Options) {
  const m = d.result;
  const marks = new Map<string, Mark>();
  const b = await chromium.launch({
    args: [
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
    ],
  });
  const contexts: BrowserContext[] = [];
  const events: InputMark[] = [];
  try {
    await prepare(d, plan, opts, { b, contexts, marks, events });
    await pause(200);
    await d.together(d.all, async (p) => {
      const mark = marks.get(p.id);
      if (mark) mark.first = await slate(p.page, 'magenta');
    });
    await pause(540);
    await d.together(d.all, async (p) => {
      await p.page.addStyleTag({ content: 'html{background:black}' });
    });
    await pause(160);
    d.epoch = elapsed();
    await plan.perform(d);
  } catch (e) {
    if (!m.diagnostics.some((entry) => entry.kind === 'assertion'))
      d.report(
        'assertion',
        m.timeline.at(-1)?.active.join('') ?? 'setup',
        String(e)
      );
    process.stderr.write(redact(String(e)) + '\n');
  } finally {
    await finish(d, { b, contexts, marks, events });
    d.save();
  }
}

async function trace(ctx: BrowserContext, dir: string, id: string) {
  const tmp = join(dir, '.trace-' + id);
  mkdirSync(tmp, { recursive: true, mode: 0o700 });
  try {
    await ctx.tracing.stop({ path: join(tmp, 'raw.zip') });
    const raw = Bun.spawnSync(['unzip', '-p', 'raw.zip', 'trace.trace'], {
      cwd: tmp,
    });
    if (raw.exitCode) throw Error('Cannot read trace');
    const lines = raw.stdout
      .toString()
      .split('\n')
      .filter(Boolean)
      .flatMap(sanitizedAction);
    await Bun.write(join(tmp, 'trace.trace'), lines.join('\n') + '\n');
    await Bun.write(join(tmp, 'trace.network'), '');
    if (
      Bun.spawnSync(
        ['zip', '-q', join(dir, id + '.zip'), 'trace.trace', 'trace.network'],
        { cwd: tmp }
      ).exitCode
    )
      throw Error('Cannot save trace');
  } finally {
    removeTree(tmp);
  }
}
export async function run(plan: Plan, opts: Options) {
  const { dir, m } = begin(plan);
  const launch = async (stack: Stack) => {
    const d = new Director(m, dir, stack, { pace: opts.pace, saveResult });
    d.save();
    await record(d, plan, opts);
  };
  try {
    const team =
      plan.spec.features.includes('catalogue') ||
      plan.spec.routes.includes('/admin');
    await isolated(launch, team);
  } catch (e) {
    m.diagnostics.push({
      kind: 'environment',
      message: redact(String(e)),
      actor: 'all',
      at: m.duration,
      step: 'setup',
    });
  }
  await assemble(dir, m, opts.crf);
  m.status =
    m.media.some((v) => v.actor === 'all' && v.sync) &&
    m.timeline.length > 0 &&
    m.timeline.every(
      (s) => s.passed && s.shots.length === plan.spec.actors.length
    ) &&
    m.diagnostics.every((d) => ['console', 'request'].includes(d.kind))
      ? 'verified'
      : 'failed';
  saveResult(dir, m);
  process.stdout.write(
    JSON.stringify({
      status: m.status,
      dir,
      diagnostics: m.diagnostics
        .filter((d) => !['console', 'request'].includes(d.kind))
        .slice(-2),
    }) + '\n'
  );
  return m;
}
type Session = {
  b: Browser;
  contexts: BrowserContext[];
  marks: Map<string, Mark>;
  events: InputMark[];
};
async function prepare(
  d: Director,
  plan: Plan,
  opts: Options,
  { b, contexts, marks, events }: Session
) {
  const dir = d.dir;
  const size = viewport(plan.spec, opts.small);
  for (const actor of plan.spec.actors) {
    const ctx = await b.newContext({
      viewport: size,
      recordVideo: { dir, size },
      deviceScaleFactor: 1,
      colorScheme: plan.spec.theme,
      locale: 'en-US',
      timezoneId: 'UTC',
      isMobile: plan.spec.device !== 'desktop',
      hasTouch: plan.spec.device !== 'desktop',
    });
    contexts.push(ctx);
    ctx.setDefaultTimeout(25000);
    await ctx.tracing.start({
      screenshots: false,
      snapshots: false,
      sources: false,
    });
    const mark = { fallback: elapsed(), first: 0, last: 0 };
    marks.set(actor.id, mark);
    const p = createPlayer(actor, await ctx.newPage(), d);
    d.players.push(p);
    await watchInputs(
      p.page,
      () => (d.result.timeline.length ? d.time() : undefined),
      p.id,
      events
    );
    observe(p, d);
    await ensureStackIdpAccounts({
      idpOrigins: d.stack.idp,
      actorId: actor.name,
      email: p.email,
    });
  }
}
async function finish(d: Director, { b, contexts, marks, events }: Session) {
  const { result: m, dir } = d;
  m.duration = d.time();
  await d.together(d.all, async (p) => {
    try {
      const mark = marks.get(p.id);
      if (mark) mark.last = await slate(p.page, 'cyan');
    } catch (e) {
      d.report('capture', p.id, String(e));
    }
  });
  await pause(750);
  await barrier(
    contexts.map(async (ctx, i) => {
      const id = m.scenario.actors[i]?.id ?? 'unknown';
      try {
        await trace(ctx, dir, id);
        m.traces.push(id + '.zip');
      } catch (e) {
        d.report('capture', id, String(e));
      }
      try {
        await ctx.close();
      } catch (e) {
        d.report('capture', id, String(e));
      }
    })
  );
  await b.close();
  writeFileSync(
    join(dir, 'inputs.json'),
    JSON.stringify({ schema: 1, events })
  );
  for (const p of d.players) {
    try {
      const raw = await p.page.video()?.path();
      const mark = marks.get(p.id);
      if (!raw || !mark) throw Error('Missing recording');
      renameReplacing(raw, join(dir, p.id + '.webm'));
      m.media.push(measure(dir, p.id, mark, d.epoch));
    } catch (e) {
      d.report('capture', p.id, String(e));
    }
  }
}
const traceEntry = z.object({
  type: z.enum(['context-options', 'before', 'after', 'input']),
  version: z.number().optional(),
  origin: z.string().optional(),
  browserName: z.string().optional(),
  platform: z.string().optional(),
  wallTime: z.number().optional(),
  monotonicTime: z.number().optional(),
  callId: z.string().optional(),
  startTime: z.number().optional(),
  endTime: z.number().optional(),
  pageId: z.string().optional(),
  class: z.string().optional(),
  method: z.string().optional(),
  title: z.string().optional(),
});
function sanitizedAction(line: string) {
  const parsed = traceEntry.safeParse(JSON.parse(line));
  if (!parsed.success) return [];
  const entry = parsed.data;
  const {
    type,
    version,
    origin,
    browserName,
    platform,
    wallTime,
    monotonicTime,
    callId,
    startTime,
    endTime,
    pageId,
    class: cls,
    method,
    title,
  } = entry;
  return [
    JSON.stringify({
      type,
      version,
      origin,
      browserName,
      platform,
      wallTime,
      monotonicTime,
      callId,
      startTime,
      endTime,
      pageId,
      class: cls,
      method,
      title: redact(title ?? ''),
      params: {},
      options: {},
    }),
  ];
}
function begin(plan: Plan) {
  const v = version();
  const run = runKey(v.revision, plan.spec.id);
  const dir = join(storage, run);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const m: Manifest = {
    schema: 1,
    scenario: plan.spec,
    run,
    version: v,
    started: calendar(),
    duration: 0,
    status: 'running',
    timeline: [],
    media: [],
    diagnostics: [],
    traces: [],
  };
  writeFileSync(join(dir, '.recorder'), String(process.pid));
  saveResult(dir, m);
  return { dir, m };
}

async function assemble(dir: string, m: Manifest, crf: number) {
  for (const task of [() => thumbnails(dir, m), () => compose(dir, m, crf)]) {
    try {
      await task();
    } catch (e) {
      m.diagnostics.push({
        kind: 'capture',
        message: redact(String(e)),
        actor: 'all',
        at: m.duration,
        step: 'composition',
      });
    }
  }
}
export async function finalizeInterrupted(m: Manifest) {
  if (m.status !== 'running' || m.media.some((v) => v.actor === 'all'))
    throw Error('Expected an interrupted recording without a composite');
  const dir = join(storage, m.run);
  const owner = join(dir, '.recorder');
  if (!existsSync(owner))
    throw Error('No local recorder identity for this run');
  if (stillActive(Number(readFileSync(owner, 'utf8'))))
    throw Error('The recorder is still running');
  const measured = m.media.length > 0;
  m.diagnostics.push({
    kind: 'capture',
    message: measured
      ? 'Recorder interrupted before composition completed. Rebuilding from measured browser recordings.'
      : 'Recorder interrupted before any actor recording was finalized.',
    actor: 'all',
    step: measured ? 'composition' : (m.timeline.at(-1)?.id ?? 'setup'),
    at: m.duration,
  });
  if (measured) await assemble(dir, m, 21);
  m.status = 'failed';
  saveResult(dir, m);
}

function stillActive(pid: number) {
  if (!Number.isSafeInteger(pid) || pid < 1) throw Error('Invalid recorder ID');
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    if (e instanceof Error && 'code' in e && e.code === 'ESRCH') return false;
    throw e;
  }
}
