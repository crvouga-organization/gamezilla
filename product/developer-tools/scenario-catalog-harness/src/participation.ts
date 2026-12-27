import type { ScenarioCatalog } from '@platform/regression-testing-harness/scenario-catalog';
import { faultsFor } from '@platform/regression-testing-harness/scenario-catalog';
import * as z from 'zod';

const EXCLUDED = z.object({
  excluded: z.string().min(40),
  checkedBy: z.string().min(1),
});

const PARTICIPATION = z.object({
  withoutFaults: z.record(z.string(), EXCLUDED),
  rules: z.record(z.string(), EXCLUDED),
  systems: z.record(
    z.string(),
    z.union([z.object({ exploredAs: z.string().min(1) }), EXCLUDED])
  ),
  commands: z.record(
    z.string(),
    z.union([
      z.object({
        performedBy: z.record(z.string(), z.array(z.string()).min(1)),
      }),
      EXCLUDED,
    ])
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
  readonly commands: readonly string[];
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
  catalogs: readonly ScenarioCatalog[]
): readonly string[] {
  const targets = new Map(
    catalogs.flatMap(({ targets: known, faults }) =>
      Object.entries(known).map(([id, target]) => [
        id,
        new Set(faultsFor(id, target.faults, faults).map(({ fault }) => fault)),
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

function commandProblems(
  { commands }: Participation,
  catalogs: readonly ScenarioCatalog[]
): readonly string[] {
  const actionsOf = new Map(
    catalogs.flatMap(({ targets }) =>
      Object.entries(targets).map(([id, { actions }]) => [id, actions] as const)
    )
  );
  return Object.entries(commands).flatMap(([command, entry]) =>
    'performedBy' in entry
      ? Object.entries(entry.performedBy).flatMap(([target, actions]) => {
          const known = actionsOf.get(target);
          return known === undefined
            ? [`${command} names ${target}, which is no target`]
            : actions
                .filter((action) => !known.includes(action))
                .map(
                  (action) =>
                    `${command} is said to be performed by ${action}, which ${target} does not have`
                );
        })
      : []
  );
}

const EVERY_COMMAND = 'commands/';

function unperformedCommands(
  { commands }: RepositoryFacts,
  catalogs: readonly ScenarioCatalog[]
): readonly string[] {
  const performed = new Set(
    catalogs.flatMap(({ targets }) =>
      Object.entries(targets).flatMap(([id, { actions }]) =>
        id.startsWith(EVERY_COMMAND) ? actions : []
      )
    )
  );
  return commands.filter((command) => !performed.has(command));
}

export function unexploredGames(
  registered: readonly string[],
  catalogs: readonly ScenarioCatalog[]
): readonly string[] {
  const targets = catalogs.flatMap((catalog) => Object.keys(catalog.targets));
  return registered
    .filter((game) => !targets.some((id) => id.startsWith(`games/${game}/`)))
    .map((game) => `${game} is a registered game, but no target explores it`);
}

function unexploredRules(
  { rules }: Participation,
  facts: RepositoryFacts,
  catalogs: readonly ScenarioCatalog[]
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

export function faultFreeTargets(
  catalogs: readonly ScenarioCatalog[]
): string[] {
  return catalogs.flatMap(({ targets }) =>
    Object.entries(targets).flatMap(([id, target]) =>
      target.faults.length === 0 && target.networks.length === 0 ? [id] : []
    )
  );
}

export function participationProblems(
  participation: Participation,
  facts: RepositoryFacts,
  catalogs: readonly ScenarioCatalog[]
): readonly string[] {
  const explored = new Set(
    catalogs.flatMap(({ targets }) =>
      Object.values(targets).map(({ system }) => system)
    )
  );
  const { systems, commands, boundaries, rules, withoutFaults } = participation;
  return [
    ...unlisted(
      faultFreeTargets(catalogs),
      withoutFaults,
      'inject a fault or explain why this target has no failure boundary and name its test'
    ),
    ...unexploredRules(participation, facts, catalogs),
    ...unlisted(
      facts.systems,
      systems,
      'name the target system that explores it, or say why none can and what checks it instead'
    ),
    ...unlisted(
      unperformedCommands(facts, catalogs),
      commands,
      'no target performs it by itself, so name the targets and actions that perform this command, or say why none can and what checks it instead'
    ),
    ...unlisted(
      facts.boundaries,
      boundaries,
      'name the faults that explore it, or say why none can and what checks it instead'
    ),
    ...missingChecks(
      { ...rules, ...systems, ...commands, ...boundaries, ...withoutFaults },
      facts.exists
    ),
    ...Object.entries(systems).flatMap(([path, entry]) =>
      'exploredAs' in entry && !explored.has(entry.exploredAs)
        ? [
            `${path} is said to be explored as ${entry.exploredAs}, but no target runs that system`,
          ]
        : []
    ),
    ...commandProblems(participation, catalogs),
    ...boundaryProblems(participation, catalogs),
  ];
}
