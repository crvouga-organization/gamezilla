import type {
  Competitor,
  Evidence,
  Knowledge,
  Observation,
  Taxonomy,
} from './knowledge-model';
import { featureCoverage } from './knowledge-query';
import type { Policy } from './operations-model';
import { compareText } from './ordering';

const DAY_MS = 86_400_000;

export function importanceOf(
  competitor: Pick<Competitor, 'priority'>
): keyof Policy['priorityMultiplier'] {
  const { relevance } = competitor.priority;
  if (relevance === 5) return 'leading';
  return relevance >= 3 ? 'standard' : 'minor';
}

function addDays(instant: string, days: number): string {
  const start = Date.parse(`${instant.slice(0, 10)}T00:00:00Z`);
  return new Date(start + Math.round(days) * DAY_MS).toISOString().slice(0, 10);
}

export type Due = {
  readonly id: string;
  readonly competitor: string;
  readonly due: string;
};

export function observationDue(
  observation: Pick<Observation, 'feature' | 'observedAt'>,
  competitor: Pick<Competitor, 'priority'>,
  knowledge: Pick<Knowledge, 'policy' | 'taxonomy'>
): string {
  const volatility =
    knowledge.taxonomy.features.find(
      (feature) => feature.id === observation.feature
    )?.volatility ?? 'medium';
  const { freshnessDays, priorityMultiplier } = knowledge.policy;
  return addDays(
    observation.observedAt,
    freshnessDays[volatility] * priorityMultiplier[importanceOf(competitor)]
  );
}

export function dueDates(knowledge: Knowledge): Due[] {
  return knowledge.competitors
    .flatMap((competitor) =>
      competitor.observations.map((observation) => ({
        id: observation.id,
        competitor: competitor.id,
        due: observationDue(observation, competitor, knowledge),
      }))
    )
    .sort((a, b) => compareText(a.due, b.due) || compareText(a.id, b.id));
}

export function staleObservations(knowledge: Knowledge, today: string): Due[] {
  return dueDates(knowledge).filter((entry) => entry.due <= today);
}

function staleCaptures(
  competitor: Competitor,
  knowledge: Knowledge,
  today: string
): Evidence[] {
  const cited = new Set(
    competitor.observations
      .filter(
        (observation) =>
          observationDue(observation, competitor, knowledge) <= today
      )
      .flatMap((observation) => observation.evidence)
  );
  const limit =
    knowledge.policy.freshnessDays.medium *
    knowledge.policy.priorityMultiplier[importanceOf(competitor)];
  return competitor.evidence.filter(
    (entry) =>
      entry.manifestStep !== null &&
      (cited.has(entry.id) || addDays(entry.capturedAt, limit) <= today)
  );
}

export function capturesDue(
  knowledge: Knowledge,
  today: string
): ReadonlySet<string> {
  return new Set(
    knowledge.competitors.flatMap((competitor) =>
      staleCaptures(competitor, knowledge, today).map((entry) => entry.id)
    )
  );
}

export type ResearchGap = {
  readonly kind:
    | 'game-not-in-taxonomy'
    | 'proof-moved'
    | 'game-needs-rivals'
    | 'rival-features-open'
    | 'rival-needs-flow'
    | 'journey-needs-rivals'
    | 'journey-unseen-in-ours'
    | 'screen-unseen-in-ours'
    | 'feature-unobserved'
    | 'feature-unaudited';
  readonly subject: string;
  readonly detail: string;
};

function catalogGaps(
  taxonomy: Taxonomy,
  catalog: readonly string[]
): ResearchGap[] {
  const known = new Set(taxonomy.games.flatMap((game) => game.catalogIds));
  return catalog
    .filter((id) => !known.has(id))
    .map((id) => ({
      kind: 'game-not-in-taxonomy' as const,
      subject: id,
      detail:
        'The product offers this game and the taxonomy has no entry for it.',
    }));
}

function openFeatures(knowledge: Knowledge): ResearchGap[] {
  return knowledge.competitors.flatMap((entry): ResearchGap[] => {
    const { open } = featureCoverage(knowledge.taxonomy, entry);
    return open.length === 0
      ? []
      : [
          {
            kind: 'rival-features-open',
            subject: entry.id,
            detail: `${String(open.length)} features have neither an observation nor a gap.`,
          },
        ];
  });
}

function auditGaps(knowledge: Knowledge): ResearchGap[] {
  const { taxonomy, competitors, ours, policy } = knowledge;
  const minimum = policy.minimumCompetitorsPerJourney;
  const walked = new Set(ours.flows.map((flow) => flow.journey));
  const seen = new Set(
    ours.evidence.flatMap((entry) => (entry.image ? [entry.screen] : []))
  );
  const gap = (
    kind: ResearchGap['kind'],
    subject: string,
    detail: string
  ): ResearchGap => ({ kind, subject, detail });
  return [
    ...competitors
      .filter((entry) => entry.flows.length + entry.gaps.length === 0)
      .map((entry) =>
        gap('rival-needs-flow', entry.id, 'No flow and no gap explains why.')
      ),
    ...taxonomy.journeys.flatMap(({ id }) => {
      const rivals = competitors.filter((entry) =>
        entry.flows.some((flow) => flow.journey === id)
      ).length;
      return [
        ...(walked.has(id)
          ? []
          : [
              gap(
                'journey-unseen-in-ours',
                id,
                'Our own flow is not recorded.'
              ),
            ]),
        ...(rivals >= minimum
          ? []
          : [
              gap(
                'journey-needs-rivals',
                id,
                `${String(rivals)} rivals have this flow, the policy asks for ${String(minimum)}.`
              ),
            ]),
      ];
    }),
    ...taxonomy.screens
      .filter(({ id }) => !seen.has(id))
      .map(({ id }) =>
        gap('screen-unseen-in-ours', id, 'Our own screen has no image.')
      ),
  ];
}

export function researchGaps(
  knowledge: Knowledge,
  catalog: readonly string[]
): ResearchGap[] {
  const { taxonomy, competitors, ours, policy } = knowledge;
  const minimum = policy.minimumCompetitorsPerGame;
  const thin = taxonomy.games.flatMap((game): ResearchGap[] => {
    const studied = competitors.filter(
      (entry) => entry.games.includes(game.id) && entry.observations.length > 0
    );
    return studied.length >= minimum
      ? []
      : [
          {
            kind: 'game-needs-rivals',
            subject: game.id,
            detail: `${String(studied.length)} studied rivals, the policy asks for ${String(minimum)}.`,
          },
        ];
  });
  const observed = new Set(
    competitors.flatMap((entry) =>
      entry.observations.map((observation) => observation.feature)
    )
  );
  const audited = new Set(ours.capabilities.map((entry) => entry.feature));
  const features = taxonomy.features.flatMap((feature): ResearchGap[] => [
    ...(observed.has(feature.id)
      ? []
      : [
          {
            kind: 'feature-unobserved' as const,
            subject: feature.id,
            detail: 'No rival has a record for this feature.',
          },
        ]),
    ...(audited.has(feature.id)
      ? []
      : [
          {
            kind: 'feature-unaudited' as const,
            subject: feature.id,
            detail: 'Our own product has not been audited for this feature.',
          },
        ]),
  ]);
  return [
    ...catalogGaps(taxonomy, catalog),
    ...thin,
    ...openFeatures(knowledge),
    ...auditGaps(knowledge),
    ...features,
  ];
}

export function movedProofs(
  knowledge: Knowledge,
  exists: (path: string) => boolean
): ResearchGap[] {
  return knowledge.ours.capabilities.flatMap((entry) =>
    entry.proof
      .filter((proof) => proof.kind !== 'observed' && !exists(proof.path))
      .map((proof) => ({
        kind: 'proof-moved' as const,
        subject: `ours.${entry.feature}${entry.game === null ? '' : `.${entry.game}`}`,
        detail: `${proof.path} is gone, so the audit of our product needs another look.`,
      }))
  );
}
