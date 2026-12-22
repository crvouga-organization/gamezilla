import { decisionProblems } from './decisions';
import type {
  Competitor,
  Evidence,
  Flow,
  Knowledge,
  Observation,
  Taxonomy,
} from './knowledge-model';
import { AWAITING } from './knowledge-publication';
import { sensitiveKinds } from './sensitive-text';

export type RepositoryFacts = {
  readonly exists: (path: string) => boolean;
  readonly digest: (path: string) => string;
  readonly imageFiles: readonly {
    readonly path: string;
    readonly bytes: number;
  }[];
  readonly knowledgeBytes: number;
};

type Index = {
  readonly features: ReadonlyMap<string, Taxonomy['features'][number]>;
  readonly games: ReadonlySet<string>;
  readonly journeys: ReadonlySet<string>;
  readonly screens: ReadonlySet<string>;
};

function indexOf(taxonomy: Taxonomy): Index {
  return {
    features: new Map(taxonomy.features.map((entry) => [entry.id, entry])),
    games: new Set(taxonomy.games.map((entry) => entry.id)),
    journeys: new Set(taxonomy.journeys.map((entry) => entry.id)),
    screens: new Set(taxonomy.screens.map((entry) => entry.id)),
  };
}

function duplicates(at: string, ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) repeated.add(id);
    seen.add(id);
  }
  return [...repeated].map((id) => `${at}: duplicate ${id}`);
}

function gameProblems(at: string, game: string | null, index: Index): string[] {
  return game === null || index.games.has(game)
    ? []
    : [`${at}: unknown game ${game}`];
}

function featureProblems(
  at: string,
  feature: string,
  game: string | null,
  index: Index
): string[] {
  const known = index.features.get(feature);
  if (known === undefined) return [`${at}: unknown feature ${feature}`];
  if (game !== null && known.games !== 'all' && !known.games.includes(game))
    return [`${at}: feature ${feature} does not apply to ${game}`];
  return [];
}

function missingReferences(
  at: string,
  wanted: readonly string[],
  known: ReadonlySet<string>
): string[] {
  return wanted
    .filter((id) => !known.has(id))
    .map((id) => `${at}: cites missing evidence ${id}`);
}

function imageProblems(
  at: string,
  evidence: Evidence,
  facts: RepositoryFacts
): string[] {
  const image = evidence.image;
  if (image === null) return [];
  if (!facts.exists(image.path)) return [`${at}: ${image.path} is missing`];
  return facts.digest(image.path) === image.sha256
    ? []
    : [`${at}: ${image.path} differs from its recorded digest`];
}

function failures(
  at: string,
  checks: readonly (readonly [boolean, string])[]
): string[] {
  return checks.flatMap(([failed, problem]) =>
    failed ? [`${at}: ${problem}`] : []
  );
}

function evidenceProblems(
  at: string,
  evidence: Evidence,
  index: Index,
  facts: RepositoryFacts
): string[] {
  const { url, method } = evidence;
  const documentary = method === 'public-document' || method === 'source-code';
  const checks: readonly (readonly [boolean, string])[] = [
    [
      evidence.screen !== null && !index.screens.has(evidence.screen),
      `unknown screen ${String(evidence.screen)}`,
    ],
    [evidence.description === AWAITING, 'nobody has described it yet'],
    [url === '' && method !== 'owner-capture', 'has no source location'],
    [
      url === '' && evidence.limitations.length === 0,
      'must say why its source location is unknown',
    ],
    [
      evidence.image === null && !documentary,
      'a capture needs an image record',
    ],
  ];
  return [
    ...gameProblems(at, evidence.game, index),
    ...imageProblems(at, evidence, facts),
    ...failures(at, checks),
  ];
}

function supportProblems(
  at: string,
  observation: Observation,
  sources: ReadonlyMap<string, Evidence>
): string[] {
  const cited = observation.evidence.flatMap((id) => sources.get(id) ?? []);
  const seen = cited.some((entry) => entry.method !== 'public-document');
  const { verification, kind, quality } = observation;
  const verified = verification === 'verified';
  const settled = verified || verification === 'documented';
  const documentsOnly = cited.length > 0 && !seen;
  return failures(at, [
    [settled && cited.length === 0, `is ${verification} without evidence`],
    [
      verified && documentsOnly,
      'is verified by documents alone; use documented',
    ],
    [
      kind === 'claim' && verified,
      'a claim is documented or reported, not verified',
    ],
    [
      kind === 'fact' && verification === 'reported',
      'a fact needs direct evidence',
    ],
    [quality !== null && !seen, 'rates quality without a direct observation'],
    [
      quality !== null && observation.availability === 'not-observed',
      'rates something that was not observed',
    ],
  ]);
}

function observationProblems(
  competitor: Competitor,
  index: Index,
  sources: ReadonlyMap<string, Evidence>
): string[] {
  const ids = new Set(sources.keys());
  const keys = competitor.observations.map(
    (entry) => `record for ${entry.feature}/${entry.game ?? 'product'}`
  );
  return [
    ...duplicates(competitor.id, keys),
    ...competitor.observations.flatMap((entry) => {
      const expected = [competitor.id, entry.feature, entry.game]
        .filter((part) => part !== null)
        .join('.');
      return [
        ...(entry.id === expected
          ? []
          : [`${entry.id}: expected id ${expected}`]),
        ...featureProblems(entry.id, entry.feature, entry.game, index),
        ...gameProblems(entry.id, entry.game, index),
        ...missingReferences(entry.id, entry.evidence, ids),
        ...supportProblems(entry.id, entry, sources),
      ];
    }),
  ];
}

function flowProblems(
  owner: string,
  flow: Flow,
  index: Index,
  evidence: ReadonlySet<string>
): string[] {
  const cited = [
    ...flow.evidence,
    ...flow.steps.flatMap((step) => step.evidence),
  ];
  const problems = [
    ...gameProblems(flow.id, flow.game, index),
    ...missingReferences(flow.id, [...new Set(cited)], evidence),
    ...flow.features.flatMap((feature) =>
      featureProblems(flow.id, feature, null, index)
    ),
  ];
  if (!flow.id.startsWith(`${owner}.flow.`))
    problems.push(`${flow.id}: expected id to start with ${owner}.flow.`);
  if (!index.journeys.has(flow.journey))
    problems.push(`${flow.id}: unknown journey ${flow.journey}`);
  if (flow.verification === 'verified' && cited.length === 0)
    problems.push(`${flow.id}: is verified without evidence`);
  return problems;
}

export function competitorProblems(
  competitor: Competitor,
  taxonomy: Taxonomy,
  facts: RepositoryFacts
): string[] {
  const index = indexOf(taxonomy);
  const sources = new Map(
    competitor.evidence.map((entry) => [entry.id, entry])
  );
  const ids = [
    ...competitor.evidence,
    ...competitor.observations,
    ...competitor.flows,
    ...competitor.gaps,
  ].map((entry) => entry.id);
  return [
    ...duplicates(competitor.id, ids),
    ...ids
      .filter((id) => !id.startsWith(`${competitor.id}.`))
      .map((id) => `${id}: expected id to start with ${competitor.id}.`),
    ...competitor.games.flatMap((game) =>
      gameProblems(competitor.id, game, index)
    ),
    ...competitor.evidence.flatMap((entry) =>
      evidenceProblems(entry.id, entry, index, facts)
    ),
    ...observationProblems(competitor, index, sources),
    ...competitor.flows.flatMap((flow) =>
      flowProblems(competitor.id, flow, index, new Set(sources.keys()))
    ),
    ...competitor.gaps.flatMap((gap) =>
      gap.features.flatMap((feature) =>
        featureProblems(gap.id, feature, null, index)
      )
    ),
    ...sensitiveKinds(JSON.stringify(competitor)).map(
      (kind) => `${competitor.id}: contains a ${kind}`
    ),
  ];
}

function oursProblems(
  knowledge: Knowledge,
  index: Index,
  facts: RepositoryFacts
): string[] {
  const { ours } = knowledge;
  const evidence = new Set(ours.evidence.map((entry) => entry.id));
  const keys = ours.capabilities.map(
    (entry) => `${entry.feature}/${entry.game ?? 'product'}`
  );
  return [
    ...duplicates('ours', keys),
    ...ours.capabilities.flatMap((entry) => {
      const at = `ours.${entry.feature}.${entry.game ?? 'product'}`;
      const settled = entry.status === 'present' || entry.status === 'partial';
      return [
        ...featureProblems(at, entry.feature, entry.game, index),
        ...gameProblems(at, entry.game, index),
        ...(settled && entry.proof.length === 0
          ? [`${at}: is ${entry.status} without proof`]
          : []),
        ...entry.proof
          .filter(
            (proof) => proof.kind === 'observed' && !evidence.has(proof.path)
          )
          .map((proof) => `${at}: proof ${proof.path} does not exist`),
      ];
    }),
    ...ours.evidence.flatMap((entry) =>
      evidenceProblems(entry.id, entry, index, facts)
    ),
    ...ours.flows.flatMap((flow) =>
      flowProblems('ours', flow, index, evidence)
    ),
    ...sensitiveKinds(JSON.stringify(ours)).map(
      (kind) => `ours: contains a ${kind}`
    ),
  ];
}

export function citableIds(knowledge: Knowledge): Set<string> {
  return new Set([
    ...knowledge.competitors.flatMap((entry) => [
      ...entry.observations.map((observation) => observation.id),
      ...entry.flows.map((flow) => flow.id),
      ...entry.evidence.map((evidence) => evidence.id),
    ]),
    ...knowledge.ours.flows.map((flow) => flow.id),
    ...knowledge.ours.evidence.map((evidence) => evidence.id),
    ...knowledge.ours.capabilities.map(
      (entry) => `ours.${entry.feature}${entry.game ? `.${entry.game}` : ''}`
    ),
  ]);
}

function opportunityProblems(knowledge: Knowledge, index: Index): string[] {
  const known = citableIds(knowledge);
  const { opportunities } = knowledge.opportunities;
  return [
    ...duplicates(
      'opportunities',
      opportunities.map((entry) => entry.id)
    ),
    ...opportunities.flatMap((entry) => [
      ...missingReferences(entry.id, entry.evidence, known),
      ...entry.features.flatMap((feature) =>
        featureProblems(entry.id, feature, null, index)
      ),
      ...(entry.games === 'all' ? [] : entry.games).flatMap((game) =>
        gameProblems(entry.id, game, index)
      ),
    ]),
  ];
}

function taxonomyProblems(taxonomy: Taxonomy, index: Index): string[] {
  const families = new Set(taxonomy.families.map((entry) => entry.id));
  return [
    ...duplicates(
      'taxonomy features',
      taxonomy.features.map((entry) => entry.id)
    ),
    ...taxonomy.features.flatMap((entry) => [
      ...(families.has(entry.family)
        ? []
        : [`${entry.id}: unknown family ${entry.family}`]),
      ...(entry.games === 'all' ? [] : entry.games).flatMap((game) =>
        gameProblems(entry.id, game, index)
      ),
    ]),
  ];
}

function audienceProblems(knowledge: Knowledge): string[] {
  const rule = knowledge.policy.audience;
  return knowledge.competitors
    .filter(({ audience }) => {
      const { storeRatings, androidDownloads, siteRank, exception } = audience;
      return !(
        exception !== null ||
        (storeRatings ?? 0) >= rule.minimumStoreRatings ||
        (androidDownloads ?? 0) >= rule.minimumAndroidDownloads ||
        (siteRank ?? Number.POSITIVE_INFINITY) <= rule.maximumSiteRank
      );
    })
    .map((entry) => `${entry.id}: has too small an audience to be a rival`);
}

function growthProblems(
  knowledge: Knowledge,
  facts: RepositoryFacts
): string[] {
  const limits = knowledge.policy.repository;
  const total = facts.imageFiles.reduce((sum, file) => sum + file.bytes, 0);
  const used = new Set(
    [...knowledge.competitors, knowledge.ours].flatMap((owner) =>
      owner.evidence.flatMap((entry) =>
        entry.image === null ? [] : [entry.image.path]
      )
    )
  );
  return [
    ...facts.imageFiles
      .filter((file) => file.bytes > limits.maxImageBytes)
      .map((file) => `${file.path}: ${String(file.bytes)} bytes is too large`),
    ...facts.imageFiles
      .filter((file) => !used.has(file.path))
      .map((file) => `${file.path}: no evidence uses it`),
    ...(total > limits.maxImagesBytes
      ? [`evidence images total ${String(total)} bytes`]
      : []),
    ...(facts.knowledgeBytes > limits.maxKnowledgeBytes
      ? [`knowledge totals ${String(facts.knowledgeBytes)} bytes`]
      : []),
  ];
}

export function knowledgeProblems(
  knowledge: Knowledge,
  facts: RepositoryFacts
): string[] {
  const index = indexOf(knowledge.taxonomy);
  return [
    ...taxonomyProblems(knowledge.taxonomy, index),
    ...duplicates(
      'competitors',
      knowledge.competitors.map((entry) => entry.id)
    ),
    ...knowledge.competitors.flatMap((entry) =>
      competitorProblems(entry, knowledge.taxonomy, facts)
    ),
    ...oursProblems(knowledge, index, facts),
    ...opportunityProblems(knowledge, index),
    ...decisionProblems(knowledge),
    ...audienceProblems(knowledge),
    ...growthProblems(knowledge, facts),
  ];
}
