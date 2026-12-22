// @io-wall-ok network process timers
import { join } from 'node:path';
import {
  type Candidate,
  landscape,
  mergeCandidates,
  parseStoreResults,
} from '@libs/competitive-intelligence-shared-ts/discovery';
import {
  type KnownIssue,
  type PlannedIssue,
  planIssues,
} from '@libs/competitive-intelligence-shared-ts/issue-plan';
import type { Knowledge } from '@libs/competitive-intelligence-shared-ts/knowledge-model';
import * as z from 'zod';
import { writeJson } from '../src/repository-files';
import { KNOWLEDGE, REPO } from './workspace';

const STORE = 'https://itunes.apple.com/search';
const LABEL = 'competitive-intelligence';

async function searchStore(
  term: string,
  game: string,
  now: string
): Promise<Candidate[]> {
  const query = new URLSearchParams({
    term,
    entity: 'software',
    country: 'us',
    limit: '25',
  });
  const response = await fetch(`${STORE}?${query.toString()}`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`store search ${String(response.status)}`);
  const body: unknown = await response.json();
  return parseStoreResults(body, game, now.slice(0, 10));
}

export async function discover(
  knowledge: Knowledge,
  now: string
): Promise<string[]> {
  const searches = knowledge.taxonomy.games.flatMap((game) =>
    game.searches.map((term) => ({ game: game.id, term }))
  );
  const settled = await Promise.allSettled(
    searches.map((entry) => searchStore(entry.term, entry.game, now))
  );
  const found = settled.flatMap((entry) =>
    entry.status === 'fulfilled' ? entry.value : []
  );
  const failed = settled.filter((entry) => entry.status === 'rejected').length;
  const candidates = mergeCandidates(
    knowledge.candidates.candidates,
    found,
    knowledge.policy.minimumStoreRatings
  );
  writeJson(join(KNOWLEDGE, 'candidates.json'), { candidates });
  return [
    `${String(searches.length)} searches, ${String(failed)} failed, ${String(candidates.length)} candidates on record`,
    ...landscape({ ...knowledge, candidates: { candidates } }).map(
      (entry) =>
        `${entry.game}: ${String(entry.studied)} studied of ${String(entry.registered)} registered; undecided: ${
          entry.undecided
            .slice(0, 5)
            .map(
              (candidate) =>
                `${candidate.name} (${String(candidate.ratings)} ratings)`
            )
            .join(', ') || 'none'
        }`
    ),
  ];
}

export async function fetchText(url: string): Promise<string> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  return response?.ok === true ? await response.text() : '';
}

const listedSchema = z.array(
  z.object({ number: z.number(), state: z.string(), body: z.string() })
);

function gh(args: readonly string[], input = ''): string {
  const run = Bun.spawnSync(['gh', ...args], {
    cwd: REPO,
    stdin: Buffer.from(input),
  });
  if (run.exitCode !== 0)
    throw new Error(
      `gh ${args[0] ?? ''} failed: ${run.stderr.toString().slice(0, 200)}`
    );
  return run.stdout.toString();
}

function knownIssues(): KnownIssue[] {
  const listed = listedSchema.parse(
    JSON.parse(
      gh([
        'issue',
        'list',
        '--state',
        'all',
        '--label',
        LABEL,
        '--limit',
        '300',
        '--json',
        'number,state,body',
      ])
    )
  );
  return listed.map((entry) => ({
    number: entry.number,
    body: entry.body,
    state: entry.state === 'OPEN' ? 'open' : 'closed',
  }));
}

function ensureLabel(): void {
  gh([
    'label',
    'create',
    LABEL,
    '--color',
    '5319e7',
    '--description',
    'Found by comparing the product with rivals',
    '--force',
  ]);
}

function createIssue(issue: PlannedIssue): string {
  return gh(
    [
      'issue',
      'create',
      '--title',
      issue.title,
      '--label',
      LABEL,
      '--body-file',
      '-',
    ],
    issue.body
  ).trim();
}

export function publishIssues(knowledge: Knowledge, apply: boolean): string[] {
  const plan = planIssues(knowledge, knownIssues());
  const held = plan.held.map((entry) => `held ${entry.id}: ${entry.reason}`);
  if (!apply)
    return [
      ...plan.create.map((issue) => `would create ${issue.id}: ${issue.title}`),
      ...held,
      'Nothing was created. The software factory builds and merges every open issue, so pass --apply only for work you want done.',
    ];
  ensureLabel();
  return [
    ...plan.create.map((issue) => `created ${createIssue(issue)}`),
    ...held,
  ];
}

const REVIEW_MARKER = '<!-- competitive-intelligence-review -->';

export function requestReview(findings: readonly string[]): string {
  if (findings.length === 0) return 'nothing needs review';
  const existing = knownIssues().find(
    (issue) => issue.state === 'open' && issue.body.includes(REVIEW_MARKER)
  );
  if (existing !== undefined)
    return `issue #${String(existing.number)} is already open`;
  ensureLabel();
  const body = [
    'The scheduled replay of recorded rival journeys found something to review.',
    '',
    ...findings.slice(0, 40).map((entry) => `- ${entry}`),
    '',
    'Run `bun run competitive refresh`, look at each changed capture, settle it with `bun run competitive review`, update the records it supports, run `bun run competitive docs` and open a pull request with the knowledge base only. Do not change the product in this issue.',
    '',
    REVIEW_MARKER,
  ].join('\n');
  return `created ${createIssue({ id: 'review', title: 'Review changes in rival products', body })}`;
}
