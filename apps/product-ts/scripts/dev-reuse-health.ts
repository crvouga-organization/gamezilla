// @io-wall-ok filesystem network timers
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  bootAttended,
  ownerBootRecords,
  processSnapshot,
} from '@pkgs/dev-owner-server-ts/dev-owner-state';
import { requireRecord } from './json-shape';
import { manifestPath, readManifest } from './manifest';
import { parseStackOptions } from './stack-options';
import type { StackPlan } from './stack-plan';
import { readPlan } from './stack-plan-file';

const origin = (port: number) => `http://127.0.0.1:${port}`;

export function matchesLaunch(
  plan: StackPlan,
  webPort: string | undefined
): boolean {
  const port = plan.ports.web;
  if (!port || (webPort && webPort !== String(port))) return false;
  const expected = parseStackOptions([
    '--instance',
    'dev',
    '--web-port',
    String(port),
    '--keep-data',
  ]);
  return (
    isDeepStrictEqual(plan.options, expected) &&
    plan.webOrigin === origin(port) &&
    plan.apiOrigin === origin(plan.ports.api) &&
    plan.ports.apiNodes.length === expected.apiNodes
  );
}

async function probe(url: string, signal: AbortSignal): Promise<boolean> {
  const response = await fetch(url, { signal, redirect: 'error' });
  await response.body?.cancel();
  return response.ok;
}

export async function apiHealthy(
  origin: string,
  signal: AbortSignal
): Promise<boolean> {
  const response = await fetch(`${origin}/api/health`, {
    signal,
    redirect: 'error',
  });
  if (!response.ok) {
    await response.body?.cancel();
    return false;
  }
  const body: unknown = await response.json().catch(() => null);
  return (
    typeof body === 'object' &&
    body !== null &&
    'status' in body &&
    body.status === 'ok'
  );
}

function attendedStorybook(root: string, pid: unknown): boolean {
  const rows = processSnapshot();
  const owner = rows.find((row) => row.pid === pid && row.root === root);
  if (!owner?.boot) return false;
  return ownerBootRecords(root).some(
    (boot) =>
      boot.id === owner.boot && boot.root === root && bootAttended(boot, rows)
  );
}

function resolveStoryPort(
  requestedStoryPort: string | undefined,
  webPort: number | null
): number {
  return requestedStoryPort !== undefined && requestedStoryPort.length > 0
    ? Number(requestedStoryPort)
    : Number(webPort) + 2;
}

export async function healthyStack(
  root: string,
  webPort: string | undefined,
  requestedStoryPort: string | undefined
) {
  const plan = readPlan(root, 'dev');
  if (!matchesLaunch(plan, webPort)) return false;
  const manifest = readManifest(manifestPath(root, 'dev'));
  if (
    manifest.webOrigin !== plan.webOrigin ||
    manifest.apiOrigin !== plan.apiOrigin
  )
    return false;
  const story = requireRecord(
    JSON.parse(
      readFileSync(
        join(root, 'pkgs/ui-root-harness-ts/.cache/storybook-dev.json'),
        'utf8'
      )
    ),
    'storybook'
  );
  const storyPort = resolveStoryPort(requestedStoryPort, plan.ports.web);
  const storyOrigin = origin(storyPort);
  if (story['status'] !== 'ready' || story['localUrl'] !== storyOrigin)
    return false;

  if (!attendedStorybook(root, story['pid'])) return false;

  async function check(timeoutMs: number) {
    const signal = AbortSignal.timeout(timeoutMs);
    const healthy = await Promise.all([
      probe(`${manifest.webOrigin}/`, signal),
      probe(`${storyOrigin}/`, signal),
      apiHealthy(manifest.webOrigin, signal),
      apiHealthy(manifest.apiOrigin, signal),
      ...plan.ports.apiNodes.map((port) => apiHealthy(origin(port), signal)),
    ]);
    return healthy.every(Boolean);
  }
  if (
    !(await check(650).catch(() => false)) &&
    !(await check(2500).catch(() => false))
  )
    return false;
  return { webOrigin: manifest.webOrigin, storyOrigin };
}
