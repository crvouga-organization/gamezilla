import {
  type CampaignScope,
  type Checkpoint,
  planUnits,
  runCampaign,
} from '@libs/competitive-intelligence-shared-ts/campaign';
import { manifestProblems } from '@libs/competitive-intelligence-shared-ts/exploration-manifest';
import type { Policy } from '@libs/competitive-intelligence-shared-ts/operations-model';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { type Browser, chromium } from '@playwright/test';
import { exploreJourney } from '../src/explorer';
import { loadManifests } from '../src/knowledge-store';
import { saveCheckpoint, saveImage } from './checkpoints';
import { KNOWLEDGE } from './workspace';

export type ExplorationPorts = {
  readonly now: () => string;
  readonly report: (line: string) => void;
  readonly fetchText: (url: string) => Promise<string>;
  readonly ourOrigin: string | undefined;
  readonly chromePath: string | undefined;
};

function robotsReader(
  fetchText: ExplorationPorts['fetchText']
): (origin: string) => Promise<string> {
  const known = new Map<string, Promise<string>>();
  return (origin) => {
    const cached = known.get(origin);
    if (cached !== undefined) return cached;
    const reading = fetchText(`${origin}/robots.txt`);
    known.set(origin, reading);
    return reading;
  };
}

function resolveWith(origin: string | undefined): (url: string) => string {
  return (url) =>
    url.startsWith('ours:')
      ? new URL(
          url.slice('ours:'.length),
          present(origin, 'COMPETITIVE_OUR_ORIGIN')
        ).toString()
      : url;
}

function redactWith(origin: string | undefined): (text: string) => string {
  if (origin === undefined) return (text) => text;
  const { hostname } = new URL(origin);
  const name = hostname.split('.').at(-2) ?? hostname;
  return (text) =>
    text
      .replaceAll(origin.replace(/\/$/, ''), 'ours:')
      .replaceAll(new RegExp(name, 'gi'), 'ours');
}

function launch(executablePath: string | undefined): Promise<Browser> {
  return chromium.launch({
    handleSIGHUP: false,
    handleSIGINT: false,
    handleSIGTERM: false,
    ...(executablePath === undefined ? {} : { executablePath }),
  });
}

export async function explore(
  start: Checkpoint,
  policy: Policy,
  ports: ExplorationPorts
): Promise<Checkpoint> {
  const wanted = [...new Set(start.units.map((unit) => unit.competitor))];
  const manifests = new Map(
    wanted.flatMap((id) =>
      loadManifests(KNOWLEDGE, id).map((entry) => [entry.competitor, entry])
    )
  );
  for (const manifest of manifests.values()) {
    const problems = manifestProblems(manifest);
    if (problems.length > 0) throw new Error(problems.join('\n'));
  }
  saveCheckpoint(start);
  const launched = { browser: await launch(ports.chromePath) };
  const running = async (): Promise<Browser> => {
    if (!launched.browser.isConnected())
      launched.browser = await launch(ports.chromePath);
    return launched.browser;
  };
  const robots = robotsReader(ports.fetchText);
  const lastVisits = new Map<string, number>();
  try {
    return await runCampaign(start, {
      concurrency: policy.capture.concurrentCompetitors,
      attempts: policy.capture.attempts,
      checkpoint: saveCheckpoint,
      report: ports.report,
      explore: async (unit) => {
        const manifest = present(manifests.get(unit.competitor), unit.id);
        const journey = present(
          manifest.journeys.find((entry) => entry.id === unit.journey),
          unit.id
        );
        return exploreJourney(manifest, journey, {
          browser: await running(),
          robots,
          lastVisits,
          resolveUrl: resolveWith(ports.ourOrigin),
          redact: redactWith(ports.ourOrigin),
          ourOrigin:
            ports.ourOrigin === undefined
              ? undefined
              : new URL(ports.ourOrigin).origin,
          now: ports.now,
          report: ports.report,
          pauseMs: policy.capture.pauseMs,
          timeoutMs: policy.capture.stepTimeoutMs,
          save: (name, bytes) => saveImage(start.id, name, bytes),
        });
      },
    });
  } finally {
    await launched.browser.close();
  }
}

export function newRun(
  scope: CampaignScope,
  at: { readonly startedAt: string; readonly process: number },
  include?: (evidenceId: string) => boolean
): Checkpoint {
  const { startedAt } = at;
  const label = Object.entries(scope)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key} ${value ?? ''}`)
    .join(', ');
  const units = planUnits(
    loadManifests(KNOWLEDGE, scope.competitor),
    scope,
    include
  );
  const name = scope.competitor ?? scope.game ?? scope.feature ?? 'all';
  return {
    id: `${startedAt.replaceAll(/[^0-9]/g, '').slice(0, 14)}-${name}-${String(at.process)}`,
    startedAt,
    scope: label === '' ? 'every recorded manifest' : `captures for ${label}`,
    units,
  };
}
