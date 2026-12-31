import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import {
  type AssumptionValues,
  scenarioValues,
} from '@product/infra-cost-shared/infra-cost-assumptions';
import {
  meteredUsd,
  NO_USAGE,
  OBJECT_MEMORY_GB,
} from '@product/infra-cost-shared/infra-cost-model';
import { evaluate } from '@product/infra-shared/hcl-eval';
import { parseConfig } from '@product/infra-shared/hcl-parse';
import { sourceFiles } from '@product/infra-shared/infra-source';
import { isJsonRecord } from '../scripts/json-shape';

const REPO = new URL('../../../', import.meta.url).pathname;
const SECONDS_PER_DAY = 86_400;
const MINUTES_PER_DAY = SECONDS_PER_DAY / 60;
const BYTES_PER_GB = 1_000_000_000;
const ROOM_ROWS_PER_ADMITTED_UPGRADE = 2;
const DB_BYTES_PER_ADMITTED_UPGRADE = 2_000;
const REJECTED_CPU_MS_PER_REQUEST = 2;
const UNTHROTTLED_RPS = 1_000;

type RateLimitSpec = { readonly limit: number; readonly period: number };
type WafRuleLimit = {
  readonly requestsPerPeriod: number;
  readonly period: number;
  readonly mitigationTimeout: number;
  readonly action: string;
  readonly characteristics: readonly string[];
};
type DailyCapInput = {
  readonly workerRequests: number;
  readonly doCalls: number;
  readonly roomUpgrades: number;
  readonly telemetryBytes: number;
  readonly telemetryFlushes: number;
};

const readText = (path: string) => Bun.file(join(REPO, path)).text();

function readConstNumber(source: string, name: string): number {
  const match = new RegExp(`const\\s+${name}\\s*=\\s*([^;]+);`).exec(source);
  const expr = present(match?.[1], `constant ${name} not found`).trim();
  const value = expr
    .split('*')
    .map((part) => Number(part.trim().replaceAll('_', '')))
    .reduce((acc, factor) => acc * factor, 1);
  expect(Number.isFinite(value) && value > 0).toBe(true);
  return value;
}

async function readWafLimit(): Promise<WafRuleLimit> {
  const source = await readText(
    'product/infrastructure/infra-shared/tofu/modules/edge/main.tf'
  );
  const ruleset = present(
    parseConfig(source).blocks.find(
      (block) =>
        block.type === 'resource' && block.labels[0] === 'cloudflare_ruleset'
    ),
    'cloudflare_ruleset block'
  );
  const rules = evaluate(
    present(ruleset.body.attributes.get('rules'), 'rules attribute'),
    { names: { var: { zone_id: 'zone-id' } }, files: sourceFiles(new Map()) }
  );
  if (!Array.isArray(rules) || rules.length !== 1 || !isJsonRecord(rules[0]))
    throw new Error('expected exactly one Free-plan WAF rate limit rule');
  const rule = rules[0];
  const ratelimit = rule['ratelimit'];
  if (!isJsonRecord(ratelimit)) throw new Error('missing ratelimit table');
  const characteristics = ratelimit['characteristics'];
  if (!Array.isArray(characteristics))
    throw new Error('missing ratelimit characteristics');
  return {
    requestsPerPeriod: Number(ratelimit['requests_per_period']),
    period: Number(ratelimit['period']),
    mitigationTimeout: Number(ratelimit['mitigation_timeout']),
    action: String(rule['action']),
    characteristics: characteristics.map(String),
  };
}

async function readWranglerRateLimits(
  path: string
): Promise<Readonly<Record<string, RateLimitSpec>>> {
  const parsed: unknown = Bun.TOML.parse(await readText(path));
  if (!isJsonRecord(parsed) || !Array.isArray(parsed['ratelimits']))
    throw new Error(`missing [[ratelimits]] in ${path}`);
  const result: Record<string, RateLimitSpec> = {};
  for (const entry of parsed['ratelimits']) {
    if (!isJsonRecord(entry) || !isJsonRecord(entry['simple']))
      throw new Error(`invalid ratelimit entry in ${path}`);
    result[String(entry['name'])] = {
      limit: Number(entry['simple']['limit']),
      period: Number(entry['simple']['period']),
    };
  }
  return result;
}

function dailyCap(spec: RateLimitSpec): number {
  return (spec.limit / spec.period) * SECONDS_PER_DAY;
}

function dailyUsd(
  input: DailyCapInput,
  values: Pick<
    AssumptionValues,
    'cpuMsPerRequest' | 'objectMsPerCall' | 'logBytesPerRequest'
  >
): number {
  return meteredUsd({
    ...NO_USAGE,
    workerRequests: input.workerRequests,
    workerCpuMs: input.workerRequests * values.cpuMsPerRequest,
    objectRequests: input.doCalls,
    objectGbSeconds:
      ((input.doCalls * values.objectMsPerCall) / 1_000) * OBJECT_MEMORY_GB,
    objectRowsWritten: input.roomUpgrades * ROOM_ROWS_PER_ADMITTED_UPGRADE,
    fileWrites: input.telemetryFlushes,
    filesStoredGb: input.telemetryBytes / BYTES_PER_GB,
    logGb: (input.workerRequests * values.logBytesPerRequest) / BYTES_PER_GB,
    databaseSentGb:
      (input.roomUpgrades * DB_BYTES_PER_ADMITTED_UPGRADE) / BYTES_PER_GB,
  });
}

async function readMeasuredGuards() {
  const waf = await readWafLimit();
  const bindings = await readWranglerRateLimits('apps/stack/wrangler.toml');
  const doorbellSrc = await readText(
    'product/app-shell/app-root-server/src/doorbell-route.ts'
  );
  const telemetrySrc = await readText(
    'product/app-shell/app-root-server/src/browser-telemetry-ingress.ts'
  );
  return {
    waf,
    doorbell: present(bindings['DOORBELL_LIMITER'], 'DOORBELL_LIMITER'),
    telemetry: present(bindings['TELEMETRY_LIMITER'], 'TELEMETRY_LIMITER'),
    room: present(bindings['ROOM_LIMITER'], 'ROOM_LIMITER'),
    listenIpPerMin: readConstNumber(doorbellSrc, 'LISTEN_IP_LIMIT'),
    ringIpPerMin: readConstNumber(doorbellSrc, 'RING_IP_LIMIT'),
    telemetryIpPerMin: readConstNumber(telemetrySrc, 'TELEMETRY_RATE_LIMIT'),
    telemetryBytesPerMin: readConstNumber(
      telemetrySrc,
      'TELEMETRY_CLIENT_MAX_BYTES_PER_MINUTE'
    ),
  };
}

test('wrangler [[ratelimits]] bindings match across apps/stack and apps/api', async () => {
  const stackLimits = await readWranglerRateLimits('apps/stack/wrangler.toml');
  const apiLimits = await readWranglerRateLimits('apps/api/wrangler.toml');
  expect(stackLimits).toEqual(apiLimits);
  expect(stackLimits).toEqual({
    DOORBELL_LIMITER: { limit: 60, period: 60 },
    TELEMETRY_LIMITER: { limit: 120, period: 60 },
    ROOM_LIMITER: { limit: 60, period: 60 },
  });
});

test('one abusive client per IP per colo has a bounded daily cost cap under #4442 and #4449', async () => {
  const g = await readMeasuredGuards();
  expect(g.waf.action).toBe('block');
  expect(g.waf.characteristics).toEqual(['cf.colo.id', 'ip.src']);
  // Conservative WAF ceiling: ignores mitigation_timeout block pause.
  const wafReqPerDay =
    (g.waf.requestsPerPeriod / g.waf.period) * SECONDS_PER_DAY;
  expect(wafReqPerDay).toBe(2_592_000);
  expect(g.telemetryIpPerMin * MINUTES_PER_DAY).toBe(dailyCap(g.telemetry));

  const singleDoorbell =
    Math.min(g.listenIpPerMin * MINUTES_PER_DAY, dailyCap(g.doorbell)) +
    Math.min(g.ringIpPerMin * MINUTES_PER_DAY, dailyCap(g.doorbell));
  const roomDay = dailyCap(g.room);
  const telemetryBytesDay = g.telemetryBytesPerMin * MINUTES_PER_DAY;
  const singleInput: DailyCapInput = {
    workerRequests: wafReqPerDay,
    doCalls: singleDoorbell + roomDay,
    roomUpgrades: roomDay,
    telemetryBytes: telemetryBytesDay,
    telemetryFlushes: MINUTES_PER_DAY,
  };
  const multiInput: DailyCapInput = {
    ...singleInput,
    doCalls: dailyCap(g.doorbell) * 2 + roomDay,
  };
  const expected = scenarioValues('expected');
  const high = scenarioValues('high');
  expect(dailyUsd(singleInput, expected)).toBeLessThan(3);
  expect(dailyUsd(singleInput, high)).toBeLessThan(5);
  expect(dailyUsd(multiInput, expected)).toBeLessThan(3);
  expect(dailyUsd(multiInput, high)).toBeLessThan(5);
  expect(
    dailyUsd(
      {
        workerRequests: wafReqPerDay,
        doCalls: 0,
        roomUpgrades: 0,
        telemetryBytes: 0,
        telemetryFlushes: 0,
      },
      { ...expected, cpuMsPerRequest: REJECTED_CPU_MS_PER_REQUEST }
    )
  ).toBeLessThan(1.5);
  const floodReq = UNTHROTTLED_RPS * SECONDS_PER_DAY;
  const floodUsd = dailyUsd(
    {
      workerRequests: floodReq,
      doCalls: floodReq,
      roomUpgrades: 0,
      telemetryBytes: 0,
      telemetryFlushes: 0,
    },
    expected
  );
  expect(floodUsd).toBeGreaterThan(dailyUsd(multiInput, expected) * 30);
});
