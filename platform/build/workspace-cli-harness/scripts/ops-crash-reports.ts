// @io-wall-ok environment network filesystem process
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  arrayOf,
  checked,
  type Guard,
  isBoolean,
  isObjectValue,
  isSafeInteger,
  isString,
  objectOf,
  optional,
} from './checked-shape';
import {
  type Crash,
  firstParty,
  isChunkMap,
  type Place,
  readableReport,
  readCrash,
  sameCrash,
  shortCode,
  signatureOf,
  sourceOf,
} from './crash-report';
import { nullable } from './json-narrow';
import { scriptClock } from './script-clock';

const MAPS_ATTEMPTS = 6;
const MAPS_WAIT_MS = 5000;
const KNOWN_PAGES = 3;

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

const issueShape = objectOf({
  number: isSafeInteger,
  state: isString,
  state_reason: optional(nullable(isString)),
  closed_at: nullable(isString),
  body: nullable(isString),
  labels: arrayOf(objectOf({ name: isString })),
  pull_request: optional(isObjectValue),
});

async function send(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(
    `https://api.github.com/repos/${required('GITHUB_REPOSITORY')}/${path}`,
    {
      signal: scriptClock.timeout(20_000),
      ...init,
      headers: {
        Authorization: `Bearer ${required('GH_TOKEN')}`,
        Accept: 'application/vnd.github+json',
        ...init.headers,
      },
    }
  );
  if (!response.ok)
    throw new Error(`GitHub ${path} returned ${String(response.status)}`);
  return response;
}

async function read<T>(path: string, guard: Guard<T>): Promise<T> {
  return checked(guard, await (await send(path)).json(), path);
}

const write = (path: string, method: 'PATCH' | 'POST', body: object) =>
  send(path, { method, body: JSON.stringify(body) });

async function releaseRun(version: string): Promise<number | undefined> {
  const { workflow_runs: runs } = await read(
    `actions/workflows/deploy-web.yml/runs?branch=main&head_sha=${version}&per_page=5`,
    objectOf({ workflow_runs: arrayOf(objectOf({ id: isSafeInteger })) })
  );
  for (const { id } of runs) {
    const { artifacts } = await read(
      `actions/runs/${String(id)}/artifacts?name=crash-maps&per_page=1`,
      objectOf({ artifacts: arrayOf(objectOf({ expired: isBoolean })) })
    );
    if (artifacts.some(({ expired }) => !expired)) return id;
  }
  return undefined;
}

async function downloadMaps(version: string, dir: string): Promise<boolean> {
  for (let attempt = 1; attempt <= MAPS_ATTEMPTS; attempt += 1) {
    const run = await releaseRun(version);
    if (run !== undefined) {
      const download = Bun.spawnSync(
        ['gh', 'run', 'download', String(run), '-n', 'crash-maps', '-D', dir],
        { stderr: 'inherit' }
      );
      if (download.exitCode !== 0) throw new Error('Cannot fetch crash maps');
      const unpack = Bun.spawnSync(
        ['tar', '--zstd', '-xf', join(dir, 'crash-maps.tar.zst'), '-C', dir],
        { stderr: 'inherit' }
      );
      if (unpack.exitCode !== 0) throw new Error('Cannot unpack crash maps');
      return true;
    }
    if (attempt < MAPS_ATTEMPTS) await scriptClock.sleep(MAPS_WAIT_MS);
  }
  return false;
}

async function placesOf(crash: Crash, dir: string): Promise<readonly Place[]> {
  const files = new Map<string, Promise<readonly string[]>>();
  const sourceLines = (path: string) => {
    const lines =
      files.get(path) ??
      send(`contents/${path}?ref=${crash.version}`, {
        headers: { Accept: 'application/vnd.github.raw+json' },
      }).then(async (response) => (await response.text()).split('\n'));
    files.set(path, lines);
    return lines;
  };
  const places: Place[] = [];
  for (const frame of crash.frames) {
    const file = join(dir, `${frame.file}.json`);
    if (!existsSync(file)) continue;
    const map: unknown = JSON.parse(readFileSync(file, 'utf8'));
    const at = sourceOf(checked(isChunkMap, map, frame.file), frame);
    if (!at || !firstParty(at.path)) continue;
    const code = shortCode((await sourceLines(at.path))[at.line - 1]);
    places.push({ ...at, code });
  }
  return places;
}

async function knownCrashes() {
  const known = [];
  for (let page = 1; page <= KNOWN_PAGES; page += 1) {
    const issues = await read(
      `issues?labels=bug-report&state=all&sort=updated&direction=desc&per_page=100&page=${String(page)}`,
      arrayOf(issueShape)
    );
    known.push(...issues.filter((issue) => !issue.pull_request));
    if (issues.length < 100) break;
  }
  return known;
}

const commitShape = objectOf({
  sha: isString,
  commit: objectOf({
    message: isString,
    committer: objectOf({ date: isString }),
  }),
});

async function describe(number: number): Promise<string> {
  const issue = await read(`issues/${String(number)}`, issueShape);
  const reported = issue.labels.some(({ name }) => name === 'bug-report');
  const crash = reported ? readCrash(issue.body ?? '') : undefined;
  if (!crash || issue.state !== 'open') return 'not an open crash report';
  if (crash.frames.length === 0) return 'the report has no script positions';
  const dir = mkdtempSync(join(tmpdir(), 'crash-maps-'));
  if (!(await downloadMaps(crash.version, dir)))
    return `no source maps for ${crash.version}`;
  const places = await placesOf(crash, dir);
  const signature = signatureOf(crash, places);
  const [top] = places;
  if (!signature || !top) return 'no position in our own code';
  const [built, touched, known] = await Promise.all([
    read(`commits/${crash.version}`, commitShape),
    read(
      `commits?sha=${crash.version}&path=${top.path}&per_page=3`,
      arrayOf(commitShape)
    ),
    knownCrashes(),
  ]);
  const report = readableReport(issue.body ?? '', {
    crash,
    places,
    signature,
    repository: required('GITHUB_REPOSITORY'),
    suspects: touched.map(({ sha, commit }) => ({
      sha,
      title: commit.message.split('\n')[0] ?? '',
    })),
  });
  if (report) await write(`issues/${String(number)}`, 'PATCH', report);
  const same = sameCrash(known, {
    number,
    signature,
    builtAt: Date.parse(built.commit.committer.date),
  });
  if (!same) return `${top.path}:${String(top.line)}`;
  await write(`issues/${String(number)}/comments`, 'POST', {
    body:
      same.state === 'open'
        ? `Same crash as #${String(same.number)}.`
        : `Same crash as #${String(same.number)}, which was fixed after this version was made.`,
  });
  await write(`issues/${String(number)}`, 'PATCH', {
    state: 'closed',
    state_reason: 'duplicate',
  });
  return `same crash as #${String(same.number)}`;
}

if (import.meta.main) {
  const number = Number(required('ISSUE_NUMBER'));
  if (!Number.isSafeInteger(number) || number < 1)
    throw new Error('ISSUE_NUMBER must be an issue number');
  process.stdout.write(`#${String(number)}: ${await describe(number)}\n`);
}
