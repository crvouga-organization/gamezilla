import * as z from 'zod';
import type { GroupCatalog } from './group-catalog';

const EXCLUDED = z.object({
  excluded: z.string().min(40),
  checkedBy: z.string().min(1),
});

const PARTICIPATION = z.object({
  rules: z.record(z.string(), EXCLUDED),
  systems: z.record(
    z.string(),
    z.union([z.object({ exploredAs: z.string().min(1) }), EXCLUDED])
  ),
  boundaries: z.record(
    z.string(),
    z.union([
      z.object({
        exploredBy: z.array(z.string()).min(1),
        faults: z.array(z.string()).min(1),
      }),
      EXCLUDED,
    ])
  ),
});

export type Participation = z.infer<typeof PARTICIPATION>;

export type RepositoryFacts = {
  readonly rules: readonly string[];
  readonly systems: readonly string[];
  readonly boundaries: readonly string[];
  readonly exists: (path: string) => boolean;
};

export function readParticipation(value: unknown): Participation {
  return PARTICIPATION.parse(value);
}

function unlisted(
  found: readonly string[],
  listed: Readonly<Record<string, unknown>>,
  question: string
): readonly string[] {
  return [
    ...found
      .filter((path) => listed[path] === undefined)
      .map((path) => `${path} is not classified: ${question}`),
    ...Object.keys(listed)
      .filter((path) => !found.includes(path))
      .map((path) => `${path} is classified but needs no entry any more`),
  ];
}

function missingChecks(
  entries: Readonly<Record<string, object>>,
  exists: (path: string) => boolean
): readonly string[] {
  return Object.entries(entries).flatMap(([path, entry]) =>
    'checkedBy' in entry &&
    typeof entry.checkedBy === 'string' &&
    !exists(entry.checkedBy)
      ? [`${path} is said to be checked by ${entry.checkedBy}, which is gone`]
      : []
  );
}

function boundaryProblems(
  { boundaries }: Participation,
  catalogs: readonly GroupCatalog[]
): readonly string[] {
  const targets = new Map(
    catalogs.flatMap(({ targets: known, faults }) =>
      Object.entries(known).map(([id, target]) => [
        id,
        new Set(
          faults
            .filter(({ action }) => target.faults.includes(action))
            .map(({ fault }) => fault)
        ),
      ])
    )
  );
  return Object.entries(boundaries).flatMap(([path, entry]) => {
    if (!('exploredBy' in entry)) return [];
    const unknown = entry.exploredBy.filter((id) => !targets.has(id));
    const injected = new Set(
      entry.exploredBy.flatMap((id) => [...(targets.get(id) ?? [])])
    );
    return [
      ...unknown.map((id) => `${path} names ${id}, which is no target`),
      ...entry.faults
        .filter((fault) => !injected.has(fault))
        .map(
          (fault) => `${path} claims ${fault}, which no named target injects`
        ),
    ];
  });
}

function unexploredRules(
  { rules }: Participation,
  facts: RepositoryFacts,
  catalogs: readonly GroupCatalog[]
): readonly string[] {
  const exercised = new Set(
    catalogs.flatMap(({ targets }) =>
      Object.values(targets).flatMap(({ sources }) => sources)
    )
  );
  return [
    ...unlisted(
      facts.rules.filter((path) => !exercised.has(path)),
      rules,
      'no target exercises these rules of a game, so say why none can and what checks them instead'
    ),
  ];
}

export function participationProblems(
  participation: Participation,
  facts: RepositoryFacts,
  catalogs: readonly GroupCatalog[]
): readonly string[] {
  const explored = new Set(
    catalogs.flatMap(({ targets }) =>
      Object.values(targets).map(({ system }) => system)
    )
  );
  const { systems, boundaries, rules } = participation;
  return [
    ...unexploredRules(participation, facts, catalogs),
    ...unlisted(
      facts.systems,
      systems,
      'name the target system that explores it, or say why none can and what checks it instead'
    ),
    ...unlisted(
      facts.boundaries,
      boundaries,
      'name the faults that explore it, or say why none can and what checks it instead'
    ),
    ...missingChecks({ ...rules, ...systems, ...boundaries }, facts.exists),
    ...Object.entries(systems).flatMap(([path, entry]) =>
      'exploredAs' in entry && !explored.has(entry.exploredAs)
        ? [
            `${path} is said to be explored as ${entry.exploredAs}, but no target runs that system`,
          ]
        : []
    ),
    ...boundaryProblems(participation, catalogs),
  ];
}
