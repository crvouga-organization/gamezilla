#!/usr/bin/env bun
// @io-wall-ok process clock environment
import { parseArgs } from 'node:util';
import type {
  CampaignScope,
  Checkpoint,
} from '@product/competitive-intelligence-shared/campaign';
import {
  capturesDue,
  movedProofs,
  type ResearchGap,
  researchGaps,
  staleObservations,
} from '@product/competitive-intelligence-shared/freshness';
import { competitorProblems } from '@product/competitive-intelligence-shared/knowledge-checks';
import type { Knowledge } from '@product/competitive-intelligence-shared/knowledge-model';
import type { Change } from '@product/competitive-intelligence-shared/knowledge-publication';
import {
  answer,
  briefLines,
  procedureLines,
} from '@product/competitive-intelligence-shared/knowledge-query';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import {
  formatKnowledge,
  loadCompetitor,
  loadKnowledge,
  loadPolicy,
  loadProcedure,
  loadTaxonomy,
} from '../src/knowledge-store';
import {
  type ComparisonScope,
  scopeProblems,
  scoreboardLines,
  standingLines,
  workOrderLines,
} from '../src/work-order';
import { accept, recordRun, reviewChange } from './acceptance';
import { readCheckpoint } from './checkpoints';
import { type ExplorationPorts, explore, newRun } from './exploration';
import { discover, fetchText, publishIssues, requestReview } from './outside';
import { adopt } from './owner-captures';
import {
  allPages,
  documentationProblems,
  integrityProblems,
  writeDocumentation,
} from './publication';
import { collectStoreScreenshots } from './store';
import { changedSince, KNOWLEDGE, repositoryFacts } from './workspace';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    competitor: { type: 'string' },
    game: { type: 'string' },
    feature: { type: 'string' },
    journey: { type: 'string' },
    run: { type: 'string' },
    text: { type: 'string' },
    from: { type: 'string' },
    app: { type: 'string' },
    change: { type: 'string' },
    as: { type: 'string' },
    note: { type: 'string', default: '' },
    limit: { type: 'string', default: '20' },
    replace: { type: 'boolean', default: false },
    apply: { type: 'boolean', default: false },
    check: { type: 'boolean', default: false },
    report: { type: 'boolean', default: false },
    all: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

function nowInstant(): string {
  return `${new Date().toISOString().slice(0, 19)}Z`;
}

const PORTS: ExplorationPorts = {
  now: nowInstant,
  report: (line) => process.stdout.write(`${line}\n`),
  fetchText,
  ourOrigin: process.env['COMPETITIVE_OUR_ORIGIN'],
  chromePath: process.env['BUN_CHROME_PATH'],
};

function startRun(include?: (id: string) => boolean): Checkpoint {
  const at = { startedAt: nowInstant(), process: process.pid };
  return newRun(scope(), at, include);
}

type Command = {
  readonly usage: string;
  readonly run: () => Promise<Outcome> | Outcome;
};
type Outcome = { readonly lines: readonly string[]; readonly ok: boolean };

const good = (lines: readonly string[]): Outcome => ({ lines, ok: true });

function limited(lines: readonly string[]): Outcome {
  const limit = Number(values.limit);
  const rest = lines.length - limit;
  return good(
    rest > 0
      ? [...lines.slice(0, limit), `… ${String(rest)} more, raise --limit`]
      : lines
  );
}

function scope(): CampaignScope {
  const { competitor, game, feature, journey } = values;
  return { competitor, game, feature, journey };
}

function openQuestions(knowledge: Knowledge): ResearchGap[] {
  return [
    ...researchGaps(
      knowledge,
      GAME_DEFINITIONS.map((game) => game.id)
    ),
    ...movedProofs(knowledge, repositoryFacts().exists),
  ];
}

function validate(): Outcome {
  const problems = values.competitor
    ? competitorProblems(
        loadCompetitor(KNOWLEDGE, values.competitor),
        loadTaxonomy(KNOWLEDGE),
        repositoryFacts()
      )
    : integrityProblems(loadKnowledge(KNOWLEDGE));
  return problems.length === 0
    ? good(['valid'])
    : { lines: problems, ok: false };
}

function documentation(): Outcome {
  const pages = allPages(loadKnowledge(KNOWLEDGE));
  if (!values.check) return good([writeDocumentation(pages)]);
  const problems = documentationProblems(pages);
  return problems.length === 0
    ? good(['documentation is current'])
    : { lines: problems, ok: false };
}

function brief(): Outcome {
  const rules = procedureLines(loadProcedure(KNOWLEDGE));
  if (!values.competitor) return good(rules);
  const rival = loadCompetitor(KNOWLEDGE, values.competitor);
  return good([...rules, '', ...briefLines(rival, loadTaxonomy(KNOWLEDGE))]);
}

type Answer = (knowledge: Knowledge, scope: ComparisonScope) => Outcome;

function ask(reply: Answer): Outcome {
  const knowledge = loadKnowledge(KNOWLEDGE);
  const { feature, game, competitor = positionals[1] } = values;
  const wanted = { feature, game, competitor };
  const problems = scopeProblems(knowledge, wanted);
  return problems.length > 0
    ? { lines: problems, ok: false }
    : reply(knowledge, wanted);
}

const query: Answer = (knowledge, wanted) => {
  const lines = answer(knowledge, { ...wanted, text: values.text });
  return lines.length > 0
    ? limited(lines)
    : good([
        'No record matches. This is missing evidence, not proof of absence.',
      ]);
};

const compare: Answer = (knowledge, wanted) =>
  good(
    wanted.feature === undefined
      ? standingLines(knowledge, wanted, Number(values.limit))
      : workOrderLines(knowledge, wanted, changedSince(knowledge.ours.revision))
  );

async function exploreScope(): Promise<Outcome> {
  const run = await explore(startRun(), loadPolicy(KNOWLEDGE), PORTS);
  return {
    lines: [
      `run ${run.id}`,
      ...run.units.flatMap((unit) =>
        unit.captures.map((capture) => capture.file)
      ),
    ],
    ok: run.units.every((unit) => unit.status !== 'failed'),
  };
}

async function finish(start: Checkpoint): Promise<Outcome> {
  if (start.units.length === 0) return good(['nothing is due']);
  const run = await explore(start, loadPolicy(KNOWLEDGE), PORTS);
  const accepted = accept(run, false);
  recordRun(run, nowInstant());
  const pages = writeDocumentation(allPages(loadKnowledge(KNOWLEDGE)));
  return good([
    `run ${run.id}`,
    ...accepted,
    pages,
    ...(run.units.some((unit) => unit.status === 'failed')
      ? [
          `some journeys failed; earlier evidence is kept. Continue with: bun run competitive resume --run ${run.id}`,
        ]
      : []),
  ]);
}

function refresh(): Promise<Outcome> {
  const due = capturesDue(loadKnowledge(KNOWLEDGE), nowInstant().slice(0, 10));
  return finish(startRun(values.all ? undefined : (id) => due.has(id)));
}

function status(): Outcome {
  const knowledge = loadKnowledge(KNOWLEDGE);
  const today = nowInstant().slice(0, 10);
  const stale = staleObservations(knowledge, today);
  const pending = knowledge.changes.changes.filter(
    (change) => change.review === 'pending'
  );
  const gaps = openQuestions(knowledge);
  return limited([
    `${String(stale.length)} records are due for review, ${String(capturesDue(knowledge, today).size)} captures can be replayed`,
    ...pending.map((change) => `changed ${change.id}`),
    ...gaps.map((gap) => `${gap.kind} ${gap.subject}: ${gap.detail}`),
    ...stale.map((entry) => `due ${entry.due} ${entry.id}`),
  ]);
}

function review(): Outcome {
  const verdict = values.as;
  if (verdict !== 'meaningful' && verdict !== 'noise')
    return { lines: ['pass --as meaningful or --as noise'], ok: false };
  return good([reviewChange(values.change ?? '', verdict, values.note)]);
}

function changeLine(change: Change): string {
  const names = (entries: readonly string[]): string =>
    entries.slice(0, 4).join('; ') || 'nothing named';
  return `\`${change.evidence}\` changed. Appeared: ${names(change.added)}. Disappeared: ${names(change.removed)}.`;
}

function popular(knowledge: Knowledge): string[] {
  return knowledge.candidates.candidates
    .filter(
      (entry) =>
        entry.decision === 'undecided' &&
        entry.ratings >= knowledge.policy.reviewStoreRatings
    )
    .map((entry) => entry.url);
}

async function watch(): Promise<Outcome> {
  const start = loadKnowledge(KNOWLEDGE);
  const changesBefore = new Set(start.changes.changes.map((c) => c.id));
  const rivalsBefore = new Set(popular(start));
  const found = await discover(start, nowInstant());
  const run = await explore(startRun(), loadPolicy(KNOWLEDGE), PORTS);
  const accepted = accept(run, false);
  recordRun(run, nowInstant());
  const knowledge = loadKnowledge(KNOWLEDGE);
  const findings = [
    ...knowledge.changes.changes
      .filter((change) => !changesBefore.has(change.id))
      .map(changeLine),
    ...run.units
      .filter((unit) => unit.status !== 'done')
      .map((unit) => `\`${unit.id}\` could not be repeated: ${unit.detail}`),
    ...popular(knowledge)
      .filter((url) => !rivalsBefore.has(url))
      .map((url) => `A popular rival is not decided yet: ${url}`),
    ...openQuestions(knowledge).map(
      (gap) => `${gap.kind} \`${gap.subject}\`: ${gap.detail}`
    ),
  ];
  return good([
    ...found,
    ...accepted,
    ...findings,
    values.report ? requestReview(findings) : 'pass --report to open an issue',
  ]);
}

const COMMANDS: Readonly<Record<string, Command>> = {
  scoreboard: {
    usage: 'scoreboard [--game id]   ours against each rival; start here',
    run: () =>
      ask((knowledge, { game }) => good(scoreboardLines(knowledge, game))),
  },
  query: {
    usage:
      'query [--feature id] [--game id] [--competitor id] [--text words] [--limit n]   narrow answers, best first',
    run: () => ask(query),
  },
  compare: {
    usage:
      'compare [RIVAL] [--game id] [--feature id] [--limit n]   where rivals beat ours; with --feature, what to change to win',
    run: () => ask(compare),
  },
  brief: {
    usage: 'brief [--competitor id]   research rules, scope and open questions',
    run: brief,
  },
  status: {
    usage: 'status   stale records, pending changes and research gaps',
    run: status,
  },
  discover: {
    usage: 'discover   search the app store for rivals of every game',
    run: async () =>
      good(await discover(loadKnowledge(KNOWLEDGE), nowInstant())),
  },
  explore: {
    usage:
      'explore [--competitor id] [--game id] [--feature id] [--journey id]   replay manifests into a staged run',
    run: exploreScope,
  },
  accept: {
    usage:
      'accept --run id [--replace]   publish staged captures; --replace while authoring a manifest',
    run: () => good(accept(readCheckpoint(values.run ?? ''), values.replace)),
  },
  refresh: {
    usage:
      'refresh [--all] [--competitor id] [--game id] [--feature id]   replay what is due, accept it, rebuild documentation',
    run: refresh,
  },
  resume: {
    usage: 'resume --run id   continue an interrupted or partly failed run',
    run: () => finish(readCheckpoint(values.run ?? '')),
  },
  review: {
    usage:
      'review --change id --as meaningful|noise [--note text]   settle a detected change',
    run: review,
  },
  adopt: {
    usage:
      'adopt --competitor id --from folder   register screenshots taken by hand',
    run: async () => {
      const id = values.competitor ?? '';
      return good([await adopt(id, values.from ?? '')]);
    },
  },
  store: {
    usage:
      'store --competitor id --app number   register the official App Store screenshots',
    run: async () =>
      good(
        await collectStoreScreenshots(
          values.competitor ?? '',
          values.app ?? '',
          nowInstant()
        )
      ),
  },
  format: {
    usage: 'format [--competitor id]   rewrite JSON in canonical form',
    run: () => good(formatKnowledge(KNOWLEDGE, values.competitor)),
  },
  validate: {
    usage: 'validate [--competitor id]   check schema, references and evidence',
    run: validate,
  },
  docs: {
    usage: 'docs [--check]   generate docs/competitive-intelligence',
    run: documentation,
  },
  issues: {
    usage:
      'issues [--apply]   plan deduplicated issues for well supported opportunities',
    run: () => good(publishIssues(loadKnowledge(KNOWLEDGE), values.apply)),
  },
  watch: {
    usage:
      'watch [--report]   scheduled replay of every journey; --report opens one review issue',
    run: watch,
  },
  pipeline: {
    usage: 'pipeline   discover, refresh, validate and document',
    run: async () => {
      const found = await discover(loadKnowledge(KNOWLEDGE), nowInstant());
      const refreshed = await refresh();
      const checked = validate();
      return {
        lines: [
          ...found,
          ...refreshed.lines,
          ...checked.lines,
          ...documentation().lines,
        ],
        ok: checked.ok,
      };
    },
  },
};

process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EPIPE') throw error;
  process.exit(0);
});

const name = values.help ? 'help' : (positionals[0] ?? 'help');
const command = COMMANDS[name];
const outcome =
  command === undefined
    ? {
        lines: [
          'bun run competitive COMMAND',
          ...Object.values(COMMANDS).map((entry) => `  ${entry.usage}`),
        ],
        ok: name === 'help',
      }
    : await command.run();
if (outcome.lines.length > 0)
  process.stdout.write(`${outcome.lines.join('\n')}\n`);
process.exitCode = outcome.ok ? 0 : 1;
