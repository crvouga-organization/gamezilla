import type {
  Competitor,
  Feature,
  Knowledge,
  Procedure,
  Taxonomy,
} from './knowledge-model';
import { compareText } from './ordering';

export function featuresFor(
  taxonomy: Taxonomy,
  games: readonly string[]
): Feature[] {
  return taxonomy.features.filter(
    (feature) =>
      feature.games === 'all' ||
      feature.games.some((game) => games.includes(game))
  );
}

export type FeatureCoverage = {
  readonly applicable: number;
  readonly observed: number;
  readonly explained: number;
  readonly open: readonly Feature[];
};

export function featureCoverage(
  taxonomy: Taxonomy,
  competitor: Pick<Competitor, 'games' | 'observations' | 'gaps'>
): FeatureCoverage {
  const applicable = featuresFor(taxonomy, competitor.games);
  const observed = new Set(
    competitor.observations.map((entry) => entry.feature)
  );
  const explained = new Set(competitor.gaps.flatMap((gap) => gap.features));
  const unobserved = applicable.filter((entry) => !observed.has(entry.id));
  const open = unobserved.filter((entry) => !explained.has(entry.id));
  return {
    applicable: applicable.length,
    observed: applicable.length - unobserved.length,
    explained: unobserved.length - open.length,
    open,
  };
}

export function procedureLines(procedure: Procedure): string[] {
  return [
    procedure.purpose,
    '',
    'Rules',
    ...procedure.rules.map((rule) => `- ${rule}`),
    '',
    'Steps',
    ...procedure.steps.map((step, index) => `${String(index + 1)}. ${step}`),
    '',
    'Quality ratings',
    ...procedure.ratings.map(
      (entry) => `- ${String(entry.rating)}: ${entry.meaning}`
    ),
    ...[
      procedure.kinds,
      procedure.verification,
      procedure.availability,
    ].flatMap((entries, index) => [
      '',
      ['Kinds', 'Verification', 'Availability'][index] ?? '',
      ...Object.entries(entries).map(([key, value]) => `- ${key}: ${value}`),
    ]),
  ];
}

export function briefLines(
  competitor: Competitor,
  taxonomy: Taxonomy
): string[] {
  const { open } = featureCoverage(taxonomy, competitor);
  return [
    `${competitor.name} (${competitor.id}) ${competitor.url}`,
    competitor.summary,
    `Games: ${competitor.games.join(', ')}`,
    `Automation: ${competitor.access.automation}. ${competitor.access.note}`,
    `Known: ${String(competitor.evidence.length)} evidence, ${String(competitor.observations.length)} observations, ${String(competitor.flows.length)} flows`,
    '',
    'Open gaps',
    ...competitor.gaps.map(
      (gap) => `- ${gap.id} (${gap.reason}): ${gap.subject}`
    ),
    '',
    `Unanswered features (${String(open.length)})`,
    ...open.map(
      (feature) =>
        `- ${feature.id} [${feature.level}${feature.games === 'all' ? '' : ` ${feature.games.join('/')}`}]: ${feature.definition}`
    ),
    '',
    `Journeys: ${taxonomy.journeys.map((entry) => entry.id).join(', ')}`,
    `Screens: ${taxonomy.screens.map((entry) => entry.id).join(', ')}`,
  ];
}

export type Question = {
  readonly feature?: string | undefined;
  readonly game?: string | undefined;
  readonly competitor?: string | undefined;
  readonly text?: string | undefined;
};

function inQuestion(
  question: Question,
  owner: string,
  entry: { readonly feature: string; readonly game: string | null }
): boolean {
  return (
    (question.competitor === undefined || question.competitor === owner) &&
    (question.feature === undefined || question.feature === entry.feature) &&
    (question.game === undefined ||
      entry.game === null ||
      entry.game === question.game)
  );
}

const ORDER = ['verified', 'documented', 'reported', 'conflicting'];

export function answer(knowledge: Knowledge, question: Question): string[] {
  const wanted = question.text?.toLowerCase();
  const found = knowledge.competitors.flatMap((competitor) =>
    competitor.observations
      .filter(
        (entry) =>
          inQuestion(question, competitor.id, entry) &&
          (wanted === undefined ||
            `${entry.feature} ${entry.statement}`
              .toLowerCase()
              .includes(wanted))
      )
      .map((entry) => ({ entry, relevance: competitor.priority.relevance }))
  );
  found.sort(
    (a, b) =>
      (b.entry.quality?.rating ?? 0) - (a.entry.quality?.rating ?? 0) ||
      ORDER.indexOf(a.entry.verification) -
        ORDER.indexOf(b.entry.verification) ||
      b.relevance - a.relevance ||
      compareText(a.entry.id, b.entry.id)
  );
  const ours = knowledge.ours.capabilities
    .filter((entry) => inQuestion(question, 'ours', entry))
    .filter(() => question.competitor === undefined)
    .filter(
      (entry) =>
        wanted === undefined ||
        `${entry.feature} ${entry.statement}`.toLowerCase().includes(wanted)
    )
    .map(
      (entry) =>
        `ours.${entry.feature}${entry.game === null ? '' : `.${entry.game}`} [${entry.status}${entry.quality === null ? '' : ` ${String(entry.quality.rating)}/5`}] ${entry.statement}`
    );
  return [
    ...ours,
    ...found.map(
      ({ entry }) =>
        `${entry.id} [${entry.availability}, ${entry.kind}, ${entry.verification}${entry.quality === null ? '' : `, ${String(entry.quality.rating)}/5`}] ${entry.statement}${entry.quality === null ? '' : ` Why: ${entry.quality.reason}`}`
    ),
  ];
}
