import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type {
  Competitor,
  Feature,
  Flow,
  Knowledge,
  Observation,
} from './knowledge-model';
import { compareText } from './ordering';

export const VERDICTS = [
  'missing',
  'incomplete',
  'behind',
  'level',
  'ahead',
  'unmatched',
  'unrated',
  'unknown',
] as const;

export type Verdict = (typeof VERDICTS)[number];

export const VERDICT_MEANING: Readonly<Record<Verdict, string>> = {
  missing: 'Ours does not have it and at least one rival does.',
  incomplete: 'Ours has part of it and at least one rival offers it.',
  behind: 'Both have it. The best rival observed is rated higher.',
  level: 'Both have it and the best rival observed is rated the same.',
  ahead: 'Both have it. Ours is rated above every rival observed.',
  unmatched: 'Ours has it and no rival was seen to offer it so far.',
  unrated: 'Both have it, and at least one side has no quality rating.',
  unknown: 'There is not enough evidence on one or both sides.',
};

type Capability = Knowledge['ours']['capabilities'][number];

export type Standing = {
  readonly competitor: string;
  readonly observation: Observation;
};

export type ComparisonRow = {
  readonly feature: Feature;
  readonly game: string | null;
  readonly verdict: Verdict;
  readonly ours: Capability | null;
  readonly standings: readonly Standing[];
  readonly best: Standing | null;
  readonly score: number;
};

const OFFERED: ReadonlySet<string> = new Set([
  'available',
  'partial',
  'paid',
  'account-required',
]);
const SETTLED: ReadonlySet<string> = new Set(['verified', 'documented']);

export function isOffered(observation: Observation): boolean {
  return (
    OFFERED.has(observation.availability) &&
    SETTLED.has(observation.verification)
  );
}

function rank(standing: Standing): number {
  return standing.observation.quality?.rating ?? 0;
}

function standingsFor(
  competitors: readonly Competitor[],
  feature: string,
  game: string | null
): Standing[] {
  return competitors
    .flatMap((competitor) => {
      const about = competitor.observations.filter(
        (entry) => entry.feature === feature
      );
      const exact = about.filter((entry) => entry.game === game);
      const general =
        game !== null && competitor.games.includes(game)
          ? about.filter((entry) => entry.game === null)
          : [];
      const chosen = game === null ? about : exact.length > 0 ? exact : general;
      return chosen.map((observation) => ({
        competitor: competitor.id,
        observation,
      }));
    })
    .sort(
      (a, b) =>
        rank(b) - rank(a) || compareText(a.observation.id, b.observation.id)
    );
}

function ratedVerdict(
  own: number | undefined,
  best: number | undefined
): Verdict {
  if (best === undefined || own === undefined) return 'unrated';
  if (own === best) return 'level';
  return own > best ? 'ahead' : 'behind';
}

function verdictOf(
  ours: Capability | null,
  offered: readonly Standing[]
): Verdict {
  if (ours === null || ours.status === 'not-audited') return 'unknown';
  const absent = ours.status === 'absent';
  if (offered.length === 0) return absent ? 'unknown' : 'unmatched';
  if (absent) return 'missing';
  if (ours.status === 'partial') return 'incomplete';
  return ratedVerdict(
    ours.quality?.rating,
    offered[0]?.observation.quality?.rating
  );
}

const SEVERITY: Readonly<Record<Verdict, number>> = {
  missing: 3,
  incomplete: 2,
  behind: 1.5,
  level: 0,
  ahead: 0,
  unmatched: 0,
  unrated: 0,
  unknown: 0,
};

function rowFor(
  knowledge: Knowledge,
  feature: Feature,
  game: string | null
): ComparisonRow {
  const { capabilities } = knowledge.ours;
  const about = capabilities.filter((entry) => entry.feature === feature.id);
  const ours =
    about.find((entry) => entry.game === game) ??
    about.find((entry) => entry.game === null) ??
    null;
  const standings = standingsFor(knowledge.competitors, feature.id, game);
  const offered = standings.filter((entry) => isOffered(entry.observation));
  const verdict = verdictOf(ours, offered);
  const reach = Math.min(1, 0.5 + offered.length / 10);
  return {
    feature,
    game,
    verdict,
    ours,
    standings,
    best: offered[0] ?? null,
    score: Math.round(feature.weight * SEVERITY[verdict] * reach * 10) / 10,
  };
}

function scopesOf(knowledge: Knowledge, feature: Feature): (string | null)[] {
  const audited = knowledge.ours.capabilities
    .filter((entry) => entry.feature === feature.id)
    .map((entry) => entry.game);
  if (audited.length > 0) return audited.includes(null) ? [null] : audited;
  const only = feature.games !== 'all' && feature.games.length === 1;
  return [only ? (feature.games[0] ?? null) : null];
}

export function compareFeatures(knowledge: Knowledge): ComparisonRow[] {
  return knowledge.taxonomy.features.flatMap((feature) =>
    scopesOf(knowledge, feature).map((game) => rowFor(knowledge, feature, game))
  );
}

export function compareGame(
  knowledge: Knowledge,
  game: string
): ComparisonRow[] {
  return knowledge.taxonomy.features
    .filter(
      (feature) => feature.games === 'all' || feature.games.includes(game)
    )
    .map((feature) => rowFor(knowledge, feature, game));
}

export type JourneyRow = {
  readonly owner: string;
  readonly flow: Flow;
  readonly presses: number;
};

export function compareJourney(
  knowledge: Knowledge,
  journey: string,
  game?: string
): JourneyRow[] {
  const owned = [
    { id: 'ours', flows: knowledge.ours.flows },
    ...knowledge.competitors,
  ].flatMap((owner) =>
    owner.flows
      .filter(
        (flow) =>
          flow.journey === journey && (game === undefined || flow.game === game)
      )
      .map((flow) => ({
        owner: owner.id,
        flow,
        presses: flow.steps.length,
      }))
  );
  return owned.sort(
    (a, b) =>
      Number(b.owner === 'ours') - Number(a.owner === 'ours') ||
      a.presses - b.presses ||
      compareText(a.flow.id, b.flow.id)
  );
}

export type OpportunityRow = {
  readonly opportunity: Knowledge['opportunities']['opportunities'][number];
  readonly priority: number;
};

function priorityOf(entry: OpportunityRow['opportunity']): number {
  const { effort } = entry;
  assert.positive(effort, 'an opportunity needs an effort above zero');
  return Math.round(((entry.impact * entry.confidence) / effort) * 10) / 10;
}

export function rankOpportunities(knowledge: Knowledge): OpportunityRow[] {
  return knowledge.opportunities.opportunities
    .map((opportunity) => ({ opportunity, priority: priorityOf(opportunity) }))
    .sort(
      (a, b) =>
        b.priority - a.priority ||
        compareText(a.opportunity.id, b.opportunity.id)
    );
}
