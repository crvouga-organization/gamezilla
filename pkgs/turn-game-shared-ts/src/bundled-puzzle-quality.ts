export const PUZZLE_DIFFICULTIES = [
  'Beginner',
  'Easy',
  'Medium',
  'Hard',
  'Expert',
  'Master',
] as const;

export type PuzzleDifficulty = (typeof PUZZLE_DIFFICULTIES)[number];

const DIFFICULTY_RANK: ReadonlyMap<string, number> = new Map(
  PUZZLE_DIFFICULTIES.map((label, index) => [label, index])
);

export function isPuzzleDifficulty(value: string): value is PuzzleDifficulty {
  return DIFFICULTY_RANK.has(value);
}

export function puzzleDifficultyRank(difficulty: string): number {
  return DIFFICULTY_RANK.get(difficulty) ?? -1;
}

export type PuzzleQualityPillar =
  | 'uniqueness'
  | 'minimality'
  | 'progression'
  | 'clarity'
  | 'authenticity';

export type PuzzleQualityRule = {
  readonly id: string;
  readonly pillar: PuzzleQualityPillar;
  readonly scope: 'platform' | 'game';
  readonly title: string;
  readonly requirement: string;
  readonly remedy: string;
};

export type PuzzleQualityFinding = {
  readonly rule: string;
  readonly target: string;
  readonly message: string;
  readonly remedy: string;
};

export type QualityPackEntry = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly difficulty: string;
  readonly definition: string;
  readonly witness: readonly string[];
};

export type QualityPack = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly puzzles: readonly QualityPackEntry[];
};

export type PuzzleQualityContract = {
  readonly rules: readonly PuzzleQualityRule[];
  readonly assessCatalog: (
    packs: readonly QualityPack[]
  ) => readonly PuzzleQualityFinding[];
};

export type QualityRulesPort = {
  readonly validateDefinition: (definition: string) => {
    readonly valid: boolean;
  };
  readonly initial: (definition: string) => {
    readonly accepted: boolean;
    readonly state?: string;
  };
  readonly apply: (
    definition: string,
    state: string,
    action: string
  ) => {
    readonly accepted: boolean;
    readonly state?: string;
  };
  readonly complete: (definition: string, state: string) => boolean;
};

export type QualityContentPort = {
  readonly rules: QualityRulesPort;
  readonly validatePublication?: (
    definition: string,
    evidence?: { readonly actions: readonly string[]; readonly state: string }
  ) => { readonly valid: boolean };
  readonly quality?: PuzzleQualityContract;
};

const ACTION_REPLAY_LIMIT = 10_000;

export const UNIVERSAL_PUZZLE_QUALITY_RULES: readonly PuzzleQualityRule[] = [
  {
    id: 'PQ-ID-UNIQUE',
    pillar: 'clarity',
    scope: 'platform',
    title: 'Unique pack and puzzle identifiers',
    requirement:
      'Every pack and every puzzle must carry a non-empty identifier used at most once in the game catalog.',
    remedy: 'Assign distinct slug identifiers to every pack and puzzle.',
  },
  {
    id: 'PQ-COPY-PRESENT',
    pillar: 'clarity',
    scope: 'platform',
    title: 'Clear, distinct player-facing titles and descriptions',
    requirement:
      'Every pack and puzzle must have non-empty copy, and puzzles inside a pack must have distinct titles.',
    remedy:
      'Provide non-empty titles and descriptions and disambiguate duplicate puzzle titles.',
  },
  {
    id: 'PQ-DIFFICULTY-KNOWN',
    pillar: 'progression',
    scope: 'platform',
    title: 'Canonical difficulty labels',
    requirement:
      'Every puzzle must use one of the ordered platform difficulty labels: Beginner, Easy, Medium, Hard, Expert, or Master.',
    remedy: 'Set difficulty to one of PUZZLE_DIFFICULTIES.',
  },
  {
    id: 'PQ-PACK-PROGRESSION',
    pillar: 'progression',
    scope: 'platform',
    title: 'Monotonic pack progression',
    requirement:
      'Catalog packs must progress in monotonically non-decreasing opening difficulty rank.',
    remedy:
      'Order packs from easier tiers to harder tiers without difficulty regressions.',
  },
  {
    id: 'PQ-WITHIN-PACK-PROGRESSION',
    pillar: 'progression',
    scope: 'platform',
    title: 'Monotonic within-pack progression',
    requirement:
      'Puzzles inside each pack must never drop to an easier difficulty tier.',
    remedy: 'Sort puzzles inside each pack from easiest to hardest.',
  },
  {
    id: 'PQ-DEFINITION-UNIQUE',
    pillar: 'minimality',
    scope: 'platform',
    title: 'No duplicate puzzles',
    requirement:
      'Each puzzle definition may appear at most once across all shipped packs of a game.',
    remedy: 'Replace duplicate puzzle definitions with distinct positions.',
  },
  {
    id: 'PQ-WITNESS-VALID',
    pillar: 'uniqueness',
    scope: 'platform',
    title: 'Valid definition and verified completion witness',
    requirement:
      'Every puzzle definition must validate, its witness must legally replay to completion, and publication checks must accept the solved evidence.',
    remedy:
      'Fix the puzzle definition or regenerate its verified solution witness.',
  },
];

function finding(
  rule: string,
  target: string,
  message: string,
  remedy: string
): PuzzleQualityFinding {
  return { rule, target, message, remedy };
}

function runWitnessActions(
  rules: QualityRulesPort,
  definition: string,
  witness: readonly string[]
): string | null {
  let change = rules.initial(definition);
  const steps = Math.min(witness.length, ACTION_REPLAY_LIMIT);
  for (let i = 0; i < steps; i += 1) {
    if (!change.accepted || change.state === undefined) return null;
    const action = witness[i];
    if (action !== undefined)
      change = rules.apply(definition, change.state, action);
  }
  return change.accepted && change.state !== undefined ? change.state : null;
}

function replayAndVerifyPuzzle(
  content: QualityContentPort,
  puzzle: QualityPackEntry
): string | null {
  if (!content.rules.validateDefinition(puzzle.definition).valid)
    return 'definition failed validateDefinition';
  if (puzzle.witness.length > ACTION_REPLAY_LIMIT)
    return 'witness exceeds replay action limit';
  const finalState = runWitnessActions(
    content.rules,
    puzzle.definition,
    puzzle.witness
  );
  if (finalState === null) return 'witness rejected during replay';
  if (!content.rules.complete(puzzle.definition, finalState))
    return 'witness did not complete puzzle';
  if (content.validatePublication === undefined) return null;
  const pub = content.validatePublication(puzzle.definition, {
    actions: puzzle.witness,
    state: finalState,
  });
  return pub.valid ? null : 'witness failed validatePublication';
}

function checkPackMetadata(
  pack: QualityPack,
  seenIds: Set<string>,
  findings: PuzzleQualityFinding[]
): void {
  if (pack.id.trim().length === 0 || seenIds.has(pack.id)) {
    findings.push(
      finding(
        'PQ-ID-UNIQUE',
        pack.id || '(empty-pack)',
        'Pack id is missing or reused',
        'Assign a unique non-empty pack id.'
      )
    );
  }
  seenIds.add(pack.id);
  if (pack.title.trim().length === 0 || pack.description.trim().length === 0) {
    findings.push(
      finding(
        'PQ-COPY-PRESENT',
        pack.id,
        'Pack title or description is empty',
        'Populate non-empty pack title and description copy.'
      )
    );
  }
}

function checkPuzzleIdentityAndCopy(
  puzzle: QualityPackEntry,
  packId: string,
  state: { readonly seenIds: Set<string>; readonly packTitles: Set<string> },
  findings: PuzzleQualityFinding[]
): void {
  const label = `${packId}/${puzzle.id || '(empty-puzzle)'}`;
  if (puzzle.id.trim().length === 0 || state.seenIds.has(puzzle.id)) {
    findings.push(
      finding(
        'PQ-ID-UNIQUE',
        label,
        'Puzzle id is missing or reused',
        'Assign a unique non-empty puzzle id.'
      )
    );
  }
  state.seenIds.add(puzzle.id);
  const title = puzzle.title.trim();
  const missingCopy =
    title.length === 0 || puzzle.description.trim().length === 0;
  if (missingCopy || state.packTitles.has(title)) {
    findings.push(
      finding(
        'PQ-COPY-PRESENT',
        label,
        missingCopy
          ? 'Puzzle title or description is empty'
          : `Duplicate title "${title}" in pack ${packId}`,
        'Use distinct, non-empty puzzle titles and descriptions.'
      )
    );
  }
  state.packTitles.add(title);
}

function checkPuzzleDifficultyStep(
  puzzle: QualityPackEntry,
  packId: string,
  prevRank: number,
  findings: PuzzleQualityFinding[]
): number {
  const rank = puzzleDifficultyRank(puzzle.difficulty);
  if (rank < 0) {
    findings.push(
      finding(
        'PQ-DIFFICULTY-KNOWN',
        `${packId}/${puzzle.id}`,
        `Unknown difficulty "${puzzle.difficulty}"`,
        'Use one of Beginner, Easy, Medium, Hard, Expert, or Master.'
      )
    );
    return prevRank;
  }
  if (rank < prevRank) {
    findings.push(
      finding(
        'PQ-WITHIN-PACK-PROGRESSION',
        `${packId}/${puzzle.id}`,
        `Difficulty "${puzzle.difficulty}" regresses within pack`,
        'Sort puzzles inside each pack monotonically.'
      )
    );
  }
  return rank;
}

function checkPuzzleDefinitionAndWitness(
  context: {
    readonly content: QualityContentPort;
    readonly packId: string;
    readonly seenDefinitions: Set<string>;
  },
  puzzle: QualityPackEntry,
  findings: PuzzleQualityFinding[]
): void {
  const target = `${context.packId}/${puzzle.id}`;
  if (context.seenDefinitions.has(puzzle.definition)) {
    findings.push(
      finding(
        'PQ-DEFINITION-UNIQUE',
        target,
        'Duplicate puzzle definition in catalog',
        'Ensure every puzzle definition is unique.'
      )
    );
  }
  context.seenDefinitions.add(puzzle.definition);
  const problem = replayAndVerifyPuzzle(context.content, puzzle);
  if (problem !== null) {
    findings.push(
      finding(
        'PQ-WITNESS-VALID',
        target,
        problem,
        'Ensure the definition validates and witness solves it cleanly.'
      )
    );
  }
}

function assessSinglePack(
  pack: QualityPack,
  content: QualityContentPort,
  state: {
    readonly seenIds: Set<string>;
    readonly seenDefinitions: Set<string>;
    readonly prevPackRank: number;
  },
  findings: PuzzleQualityFinding[]
): number {
  checkPackMetadata(pack, state.seenIds, findings);
  const firstRank = puzzleDifficultyRank(pack.puzzles[0]?.difficulty ?? '');
  if (
    pack.puzzles.length > 0 &&
    firstRank >= 0 &&
    firstRank < state.prevPackRank
  ) {
    findings.push(
      finding(
        'PQ-PACK-PROGRESSION',
        pack.id,
        `Opening difficulty "${pack.puzzles[0]?.difficulty}" regresses below prior pack`,
        'Order packs monotonically by opening difficulty.'
      )
    );
  }
  const packTitles = new Set<string>();
  let prevRank = -1;
  for (const puzzle of pack.puzzles) {
    checkPuzzleIdentityAndCopy(
      puzzle,
      pack.id,
      { seenIds: state.seenIds, packTitles },
      findings
    );
    prevRank = checkPuzzleDifficultyStep(puzzle, pack.id, prevRank, findings);
    checkPuzzleDefinitionAndWitness(
      { content, packId: pack.id, seenDefinitions: state.seenDefinitions },
      puzzle,
      findings
    );
  }
  return firstRank >= 0 ? firstRank : state.prevPackRank;
}

export function evaluateBundledPuzzleQuality(
  _gameId: string,
  content: QualityContentPort,
  packs: readonly QualityPack[]
): readonly PuzzleQualityFinding[] {
  const findings: PuzzleQualityFinding[] = [];
  const seenIds = new Set<string>();
  const seenDefinitions = new Set<string>();
  let prevPackRank = -1;
  for (const pack of packs) {
    prevPackRank = assessSinglePack(
      pack,
      content,
      { seenIds, seenDefinitions, prevPackRank },
      findings
    );
  }
  if (content.quality !== undefined) {
    for (const issue of content.quality.assessCatalog(packs))
      findings.push(issue);
  }
  return findings;
}

export function assertBundledPuzzleQuality(
  gameId: string,
  content: QualityContentPort,
  packs: readonly QualityPack[]
): void {
  const findings = evaluateBundledPuzzleQuality(gameId, content, packs);
  if (findings.length === 0) return;
  const preview = findings
    .slice(0, 8)
    .map((item) => `[${item.rule}] ${item.target}: ${item.message}`)
    .join('; ');
  throw new Error(
    `${gameId}: ${findings.length} puzzle quality violation(s): ${preview}`
  );
}
