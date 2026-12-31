import { GAME_CAPABILITIES } from '@platform/turn-game-shared/game-capabilities';
import type { HarnessGame } from '@product/game-session-harness/harness-game';
import {
  executionGameProblems,
  suiteCaseProblems,
} from './conformance-enrollment';
import {
  type ConformanceNeed,
  capabilitiesOf,
  isNeed,
  offersAll,
  SHARED_SPECIFICATIONS,
  sharedSpecificationStem,
  specificationTableProblems,
} from './shared-specifications';

export const CONFORMANCE_AREAS = [
  'rules',
  'simulation',
  ...GAME_CAPABILITIES,
] as const;
export type ConformanceArea = (typeof CONFORMANCE_AREAS)[number];

export type ConformanceSuite = {
  readonly id: string;
  readonly area: ConformanceArea;
  readonly binds: (game: HarnessGame) => boolean;
};

export type PlannedCodeSuite = {
  readonly id: string;
  readonly area: ConformanceArea;
  readonly needs?: readonly ConformanceNeed[];
  readonly registers: Readonly<Record<string, boolean>> | null;
};

export function codeConformanceSuites(
  planned: readonly PlannedCodeSuite[]
): readonly ConformanceSuite[] {
  return planned.map((suite) => ({
    id: suite.id,
    area: suite.area,
    binds: (game) => suite.registers?.[game.shared.id] === true,
  }));
}

export function specificationConformanceSuites(
  specUris: readonly string[],
  table: Readonly<Record<string, readonly string[]>> = SHARED_SPECIFICATIONS
): readonly ConformanceSuite[] {
  return specUris.flatMap((uri) => {
    const needs = table[sharedSpecificationStem(uri)];
    if (needs === undefined || !needs.every(isNeed)) return [];
    return capabilitiesOf(needs).map((area) => ({
      id: uri,
      area,
      binds: (game: HarnessGame) => offersAll(game, needs),
    }));
  });
}

function cellAt<T>(cells: readonly T[], index: number): T {
  const cell = cells[index];
  if (cell === undefined) {
    throw new Error(`expected table cell ${index} to be present`);
  }
  return cell;
}

type ConformanceCell =
  | { readonly status: 'unsupported' }
  | { readonly status: 'bound'; readonly suites: readonly string[] }
  | { readonly status: 'missing' };

export type ConformanceRow = {
  readonly game: string;
  readonly cells: Readonly<Record<ConformanceArea, ConformanceCell>>;
};

export function conformanceMatrix(
  games: readonly HarnessGame[],
  suites: readonly ConformanceSuite[]
): readonly ConformanceRow[] {
  return games.map((game) => {
    const cell = (area: ConformanceArea): ConformanceCell => {
      if (!offersAll(game, [area])) return { status: 'unsupported' };
      const bound = suites
        .filter((suite) => suite.area === area && suite.binds(game))
        .map((suite) => suite.id);
      return bound.length === 0
        ? { status: 'missing' }
        : { status: 'bound', suites: bound };
    };
    return {
      game: game.label,
      cells: conformanceCells(cell),
    };
  });
}

function conformanceCells(
  cell: (area: ConformanceArea) => ConformanceCell
): Record<ConformanceArea, ConformanceCell> {
  return {
    rules: cell('rules'),
    simulation: cell('simulation'),
    'vs-human': cell('vs-human'),
    'vs-bot': cell('vs-bot'),
    matchmaking: cell('matchmaking'),
    history: cell('history'),
    puzzles: cell('puzzles'),
  };
}

export function enrollmentProblems(
  registered: readonly { readonly id: string }[],
  harness: readonly HarnessGame[]
): readonly string[] {
  const out: string[] = [];
  const harnessIds = new Set(harness.map((game) => game.shared.id));
  const registeredIds = new Set(registered.map((game) => game.id));
  for (const game of registered)
    if (!harnessIds.has(game.id))
      out.push(
        `"${game.id}" is in PLAYABLE_GAME_DEFINITIONS but not HARNESS_GAMES — add its HarnessGame to HARNESS_GAMES (@product/game-plugins-harness/harness-games) so the shared suites hold it`
      );
  for (const game of harness)
    if (!registeredIds.has(game.shared.id))
      out.push(
        `"${game.shared.id}" (${game.label}) is in HARNESS_GAMES but not PLAYABLE_GAME_DEFINITIONS — register its defineGame value, or list a test-only game beside the reference game (tests/conformance-world.ts)`
      );
  if (out.length > 0) return out;
  for (const [index, game] of harness.entries()) {
    const definition = registered[index];
    if (definition?.id !== game.shared.id)
      out.push(
        `HARNESS_GAMES[${String(index)}] is "${game.shared.id}" but PLAYABLE_GAME_DEFINITIONS[${String(index)}] is "${String(definition?.id)}" — list the harness games in registry order`
      );
    else if (definition !== game.shared)
      out.push(
        `"${game.shared.id}": HARNESS_GAMES holds another definition than PLAYABLE_GAME_DEFINITIONS registers — use the registered defineGame value itself`
      );
  }
  return out;
}

export function emptySuiteProblems(
  planned: readonly PlannedCodeSuite[]
): readonly string[] {
  return planned.flatMap((suite) => {
    if (suite.registers === null)
      return [
        `${suite.id} never calls forEveryGame — a conformance suite registers its cases through forEveryGame(import.meta.path, …)`,
      ];
    const bound = Object.keys(suite.registers);
    return bound.length > 0 &&
      bound.every((game) => suite.registers?.[game] !== true)
      ? [
          `${suite.id} registers no case for any game it binds (${bound.join(', ')}) — add its tests inside forEveryGame, or delete it`,
        ]
      : [];
  });
}

function missingEvidenceProblems(
  rows: readonly ConformanceRow[]
): readonly string[] {
  return rows.flatMap((row) =>
    CONFORMANCE_AREAS.filter(
      (area) => row.cells[area].status === 'missing'
    ).map((area) =>
      area === 'rules'
        ? `${row.game} is held to no rules suite — every game is; add one under tests/conformance/rules/`
        : `${row.game} offers ${area} but no shared suite or specification requires a case of it — add a suite under tests/conformance/${area}/ or list a product/play/specs specification showing it in SHARED_SPECIFICATIONS`
    )
  );
}

export type ConformancePlan = {
  readonly registered: readonly { readonly id: string }[];
  readonly harness: readonly HarnessGame[];
  readonly games: readonly HarnessGame[];
  readonly codeSuites: readonly PlannedCodeSuite[];
  readonly specifications: readonly string[];
  readonly table: Readonly<Record<string, readonly string[]>>;
};

export function planConformance(plan: ConformancePlan): {
  readonly matrix: readonly ConformanceRow[];
  readonly problems: readonly string[];
} {
  const matrix = conformanceMatrix(plan.games, [
    ...codeConformanceSuites(plan.codeSuites),
    ...specificationConformanceSuites(plan.specifications, plan.table),
  ]);
  return {
    matrix,
    problems: [
      ...enrollmentProblems(plan.registered, plan.harness),
      ...executionGameProblems(plan.harness, plan.games),
      ...specificationTableProblems(plan.table, plan.specifications),
      ...emptySuiteProblems(plan.codeSuites),
      ...plan.codeSuites.flatMap((suite) =>
        suiteCaseProblems(
          suite,
          plan.games
            .filter((game) =>
              offersAll(game, [suite.area, ...(suite.needs ?? [])])
            )
            .map((game) => game.shared.id)
        )
      ),
      ...missingEvidenceProblems(matrix),
    ],
  };
}

export function formatConformanceMatrix(
  rows: readonly ConformanceRow[]
): string {
  const header = ['game', ...CONFORMANCE_AREAS];
  const lines = rows.map((row) => [
    row.game,
    ...CONFORMANCE_AREAS.map((area) => {
      const cell = row.cells[area];
      return cell.status === 'unsupported'
        ? '—'
        : cell.status === 'missing'
          ? 'MISSING'
          : `${String(cell.suites.length)} suite${cell.suites.length === 1 ? '' : 's'}`;
    }),
  ]);
  const widths = header.map((_, column) =>
    Math.max(...[header, ...lines].map((line) => cellAt(line, column).length))
  );
  const render = (line: readonly string[]) =>
    `| ${line.map((text, column) => text.padEnd(cellAt(widths, column))).join(' | ')} |`;
  return [
    render(header),
    render(widths.map((width) => '-'.repeat(width))),
    ...lines.map(render),
  ].join('\n');
}
