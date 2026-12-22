import {
  type ComparisonRow,
  compareFeatures,
  compareGame,
  compareRival,
  isLosing,
  rankOpportunities,
  type Score,
  type Standing,
  scoreboard,
  scoreOf,
  type Verdict,
} from '@libs/competitive-intelligence-shared-ts/comparison';
import { decisionFor } from '@libs/competitive-intelligence-shared-ts/decisions';
import type {
  Evidence,
  Knowledge,
} from '@libs/competitive-intelligence-shared-ts/knowledge-model';

export type ComparisonScope = {
  readonly competitor?: string | undefined;
  readonly game?: string | undefined;
  readonly feature?: string | undefined;
};

const COMMAND = 'bun run --silent competitive';
const RIVALS_SHOWN = 3;
const IMAGES_SHOWN = 4;

function closest(
  wanted: string,
  known: readonly { readonly id: string; readonly text: string }[]
): string[] {
  const plain = wanted.toLowerCase();
  const words = plain.split(/[^a-z0-9]+/).filter((word) => word.length > 2);
  const stem = (word: string): string => word.replace(/s$/, '');
  const hits = (text: string): number =>
    words.filter((word) => text.toLowerCase().includes(stem(word))).length;
  return known
    .map(({ id, text }) => ({ id, hits: hits(id) * 2 + hits(text) }))
    .filter((entry) => entry.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 5)
    .map((entry) => entry.id);
}

export function scopeProblems(
  knowledge: Knowledge,
  scope: ComparisonScope
): string[] {
  const { features, games } = knowledge.taxonomy;
  const kinds = [
    {
      kind: 'feature',
      id: scope.feature,
      known: features.map((entry) => ({
        id: entry.id,
        text: `${entry.name} ${entry.definition}`,
      })),
    },
    {
      kind: 'game',
      id: scope.game,
      known: games.map((entry) => ({ id: entry.id, text: entry.name })),
    },
    {
      kind: 'competitor',
      id: scope.competitor,
      known: knowledge.competitors.map((entry) => ({
        id: entry.id,
        text: `${entry.name} ${entry.url}`,
      })),
    },
  ];
  return kinds.flatMap(({ kind, id, known }) => {
    if (id === undefined || known.some((entry) => entry.id === id)) return [];
    const near = closest(id, known);
    const options = near.length > 0 ? near : known.map((entry) => entry.id);
    return [`unknown ${kind} "${id}". Try: ${options.join(', ')}`];
  });
}

function rowsFor(
  knowledge: Knowledge,
  scope: ComparisonScope
): ComparisonRow[] {
  const rival = knowledge.competitors.find(
    (entry) => entry.id === scope.competitor
  );
  const all = (): ComparisonRow[] =>
    scope.game === undefined
      ? compareFeatures(knowledge)
      : compareGame(knowledge, scope.game);
  return (rival ? compareRival(knowledge, rival, scope.game) : all()).filter(
    (row) => scope.feature === undefined || row.feature.id === scope.feature
  );
}

function scoreText(score: Score): string {
  return `behind ${String(score.behind)}, level ${String(score.level)}, ahead ${String(score.ahead)}, only ours ${String(score.onlyOurs)}, unproven ${String(score.unproven)}`;
}

function nameOf(row: ComparisonRow, asked?: string): string {
  const known = row.game === null || row.game === asked;
  return known ? row.feature.id : `${row.feature.id}/${row.game}`;
}

function rated(quality: { readonly rating: number } | null): string {
  return quality === null ? 'unrated' : `${String(quality.rating)}/5`;
}

function oursText(row: ComparisonRow): string {
  return row.ours === null
    ? 'not audited'
    : `${row.ours.status} ${rated(row.ours.quality)}`;
}

function planFor(
  knowledge: Knowledge,
  row: ComparisonRow
): Knowledge['opportunities']['opportunities'] {
  return rankOpportunities(knowledge)
    .map((entry) => entry.opportunity)
    .filter(
      (entry) =>
        entry.features.includes(row.feature.id) &&
        (row.game === null ||
          entry.games === 'all' ||
          entry.games.includes(row.game)) &&
        entry.status !== 'declined'
    );
}

function gapLine(
  knowledge: Knowledge,
  row: ComparisonRow,
  asked: string | undefined
): string {
  const plan = planFor(knowledge, row)[0];
  const best =
    row.best === null
      ? 'none'
      : `${row.best.competitor} ${rated(row.best.observation.quality)}`;
  const decision = decisionFor(knowledge, row);
  return [
    `${String(row.score)} ${row.verdict} ${nameOf(row, asked)}: ours ${oursText(row)}`,
    `best ${best}`,
    ...(plan === undefined ? [] : [`plan ${plan.id}`]),
    ...(decision === null ? [] : [`decided ${decision.choice}`]),
  ].join(', ');
}

function named(
  title: string,
  names: ReadonlyMap<ComparisonRow, string>,
  verdicts: readonly Verdict[]
): string[] {
  const found = [...names].flatMap(([row, name]) =>
    verdicts.includes(row.verdict) ? [name] : []
  );
  return found.length === 0 ? [] : [`${title}: ${found.join(', ')}`];
}

export function standingLines(
  knowledge: Knowledge,
  scope: ComparisonScope,
  limit: number
): string[] {
  const rows = rowsFor(knowledge, scope);
  const gaps = rows
    .filter((row) => isLosing(row.verdict))
    .sort((a, b) => b.score - a.score);
  const names = new Map(rows.map((row) => [row, nameOf(row, scope.game)]));
  const more = gaps.length - limit;
  const who = scope.competitor ?? 'every rival together';
  const [first] = gaps;
  const flag = scope.competitor === undefined ? '' : ` ${scope.competitor}`;
  const game = first?.game ?? scope.game;
  return [
    `Ours against ${who}${scope.game === undefined ? '' : ` in ${scope.game}`}: ${scoreText(scoreOf(rows))}`,
    '',
    'Behind, most valuable first',
    ...gaps.slice(0, limit).map((row) => gapLine(knowledge, row, scope.game)),
    ...(more > 0 ? [`… ${String(more)} more, raise --limit`] : []),
    '',
    ...named('Ahead, keep it', names, ['ahead']),
    ...named('Level', names, ['level']),
    ...named('Only ours', names, ['unmatched']),
    ...named('Unproven, rate both sides to settle', names, ['unrated']),
    ...named('No evidence', names, ['unknown']),
    ...(first === undefined
      ? []
      : [
          '',
          `Next: ${COMMAND} compare${flag} --feature ${first.feature.id}${game === undefined ? '' : ` --game ${game}`}`,
        ]),
  ];
}

function sources(
  evidence: readonly Evidence[],
  ids: readonly string[]
): string[] {
  const cited = evidence.filter((entry) => ids.includes(entry.id));
  const images = cited.flatMap((entry) =>
    entry.image === null ? [] : [`  Look: ${entry.image.path} (${entry.title})`]
  );
  const links = cited
    .filter((entry) => entry.image === null)
    .map((entry) => `  Read: ${entry.url} (${entry.title})`);
  return [...images, ...links].slice(0, IMAGES_SHOWN);
}

function reasons(
  quality: { readonly rating: number; readonly reason: string } | null,
  limitations: readonly string[]
): string[] {
  return [
    ...(quality === null ? [] : [`  Why ${rated(quality)}: ${quality.reason}`]),
    ...limitations.map((entry) => `  Limit: ${entry}`),
  ];
}

function oursLines(
  knowledge: Knowledge,
  row: ComparisonRow,
  changed: ReadonlySet<string>
): string[] {
  const { ours } = row;
  if (ours === null) return ['Ours: not audited'];
  const proof = ours.proof.map((entry) => entry.path);
  const moved = proof.filter((path) => changed.has(path));
  return [
    `Ours: ${oursText(row)}. ${ours.statement}`,
    ...reasons(ours.quality, ours.limitations),
    ...ours.proof
      .filter((entry) => entry.kind !== 'observed')
      .map((entry) => `  Code: ${entry.path} (${entry.kind})`),
    ...sources(knowledge.ours.evidence, proof),
    ...(moved.length === 0
      ? []
      : [
          `  Check first: ${moved.join(', ')} changed since the audit of ${knowledge.ours.auditedAt}, so this may be out of date.`,
        ]),
  ];
}

function rivalLines(knowledge: Knowledge, standing: Standing): string[] {
  const { observation } = standing;
  const evidence =
    knowledge.competitors.find((entry) => entry.id === standing.competitor)
      ?.evidence ?? [];
  return [
    `${observation.id}: ${observation.availability} ${rated(observation.quality)}, ${observation.verification} ${observation.kind}. ${observation.statement}`,
    ...reasons(observation.quality, observation.limitations),
    ...sources(evidence, observation.evidence),
  ];
}

function decisionLines(knowledge: Knowledge, row: ComparisonRow): string[] {
  const decision = decisionFor(knowledge, row);
  if (decision === null) return [];
  const { choice, decidedAt, pullRequests, reason, revisit } = decision;
  const pulls = pullRequests.map((id) => ` #${String(id)}`).join('');
  return [
    `Decided ${choice} on ${decidedAt}${pulls}: ${reason}${revisit === null ? '' : ` Look again: ${revisit}`}`,
  ];
}

function goal(row: ComparisonRow): string {
  const theirs = row.best?.observation.quality?.rating;
  switch (row.verdict) {
    case 'missing':
    case 'incomplete':
    case 'behind':
      if (theirs === undefined)
        return 'Goal: offer all of it, then rate both sides. The rival has no rating yet, so look at its evidence first.';
      return theirs === 5
        ? 'Goal: offer all of it at 5/5. The rival is already at the top, so also fix one of its limits above.'
        : `Goal: offer all of it at ${theirs === 4 ? '5/5' : `${String(theirs + 1)}/5 or better`}. The best rival is at ${String(theirs)}/5.`;
    case 'level':
      return 'Goal: remove one limit above that the rival shares, to move ahead.';
    case 'unrated':
      return 'Goal: settle it. Rate both sides, a rival only for something seen working. If a rival can only be read about, make ours do everything its statement describes.';
    case 'unknown':
      return 'Goal: collect evidence. Study the rival feature before building anything.';
    default:
      return 'Goal: keep the lead. Do not regress it.';
  }
}

export function workOrderLines(
  knowledge: Knowledge,
  scope: ComparisonScope,
  changed: ReadonlySet<string>
): string[] {
  const rows = rowsFor(knowledge, scope).sort((a, b) => b.score - a.score);
  if (rows.length === 0)
    return ['This feature does not apply to that rival or game.'];
  return rows.flatMap((row, index) => [
    ...(index === 0 ? [] : ['']),
    `${nameOf(row)}: ${row.verdict}. ${row.feature.definition}`,
    ...oursLines(knowledge, row, changed),
    ...row.standings
      .slice(0, RIVALS_SHOWN)
      .flatMap((standing) => rivalLines(knowledge, standing)),
    ...planFor(knowledge, row).map(
      (plan) => `Plan ${plan.id}: ${plan.recommendation} Avoid: ${plan.avoid}`
    ),
    ...decisionLines(knowledge, row),
    goal(row),
    ...(index === rows.length - 1
      ? [
          `Done when: the capability in ours.json has its new status, rating and proof, its entry in decisions.json is gone, \`${COMMAND} docs\` and \`${COMMAND} validate\` pass, and this command says ahead.`,
        ]
      : []),
  ]);
}

export function scoreboardLines(knowledge: Knowledge, game?: string): string[] {
  return [
    'Most used rivals first. Unproven means a side has no rating or evidence.',
    ...scoreboard(knowledge, game).map(
      ({ rival, score }) => `${rival.id}: ${scoreText(score)}`
    ),
    `Next: ${COMMAND} compare RIVAL${game === undefined ? '' : ` --game ${game}`}`,
  ];
}
