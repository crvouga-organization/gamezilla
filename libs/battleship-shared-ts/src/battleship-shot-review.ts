import { present } from '@pkgs/assert-root-shared-ts/present';
import type {
  CompanionMood,
  MoveGrade,
} from '@pkgs/turn-game-shared-ts/game-companion';
import { isRegretted } from '@pkgs/turn-game-shared-ts/game-companion';
import {
  BOARD_SIZE,
  offsetCell,
  orthogonalNeighbours,
} from './battleship-board';
import { chooseBattleshipShot } from './battleship-bot';
import {
  densestCell,
  huntDensity,
  shotDensity,
} from './battleship-bot-density';
import {
  minimumRemainingLength,
  type ShotIntel,
  shotIntel,
} from './battleship-intel';
import {
  type BattleshipPosition,
  parseRound,
  readBattleshipPosition,
  type Shot,
} from './battleship-position';
import {
  parseProposal,
  type Round,
  roundCells,
  roundProposal,
} from './battleship-rounds';

export type ShotDefect =
  | 'dead-pocket'
  | 'ignored-hit'
  | 'missed-line'
  | 'wasted-power'
  | 'low-density';

export type ShotDiagnosis = {
  readonly round: Round;
  readonly cell: string;
  readonly defect: ShotDefect | null;
  readonly sank: boolean;
  readonly hitCount: number;
  readonly alignedHits: boolean;
  readonly isolatedHitCell: string | null;
  readonly viableCells: number;
  readonly playedScore: number;
  readonly bestProposal: string;
  readonly bestRound: Round;
  readonly bestCell: string;
  readonly bestScore: number;
  readonly grade: MoveGrade;
  readonly regret: boolean;
  readonly notable: boolean;
  readonly mood: CompanionMood;
  readonly topic: 'fleetSearch' | 'fleetHit' | 'fleetLine' | 'fleetSunk';
  readonly accuracy: number;
  readonly firstSeatShare: number;
  readonly minRemainingLength: number;
};

export type ShotSuggestion = {
  readonly action: string;
  readonly round: Round;
  readonly cell: string;
  readonly possibilities: number;
  readonly alignedHits: boolean;
  readonly unresolvedHitCell: string | null;
  readonly minRemainingLength: number;
  readonly viableSpan: number;
};

const AXES = [
  { dc: 1, dr: 0 },
  { dc: 0, dr: 1 },
] as const;

function openLineEnd(
  hit: string,
  delta: { readonly dc: number; readonly dr: number },
  hits: ReadonlySet<string>,
  targeted: ReadonlySet<string>
): readonly string[] {
  for (let step = 1; step <= BOARD_SIZE; step += 1) {
    const at = offsetCell(hit, delta, step);
    if (at === null || !hits.has(at)) {
      return at !== null && !targeted.has(at) ? [at] : [];
    }
  }
  return [];
}

function alignedExtensionsList(intel: ShotIntel): readonly string[] {
  const hits = new Set(intel.unresolved);
  const found = intel.unresolved.flatMap((hit) =>
    AXES.filter((axis) => {
      const next = offsetCell(hit, axis);
      return next !== null && hits.has(next);
    }).flatMap((axis) => [
      ...openLineEnd(hit, axis, hits, intel.targeted),
      ...openLineEnd(hit, { dc: -axis.dc, dr: -axis.dr }, hits, intel.targeted),
    ])
  );
  return [...new Set(found)];
}

function hitShareBalance(battle: BattleshipPosition): number {
  const whiteHits = battle.shots.white.filter(
    (shot) => shot.outcome !== 'miss'
  ).length;
  const blackHits = battle.shots.black.filter(
    (shot) => shot.outcome !== 'miss'
  ).length;
  const edge = (whiteHits - blackHits) / 17;
  return Math.min(0.95, Math.max(0.05, 0.5 + 0.4 * Math.tanh(edge * 2.5)));
}

function detectSingleDefect(args: {
  readonly cell: string;
  readonly intel: ShotIntel;
  readonly scores: ReadonlyMap<string, number>;
  readonly hunt: ReadonlyMap<string, number>;
  readonly aligned: readonly string[];
  readonly ratio: number;
}): ShotDefect | null {
  const { cell, intel, scores, hunt, aligned, ratio } = args;
  if (!hunt.has(cell)) return 'dead-pocket';
  if (intel.unresolved.length > 0 && !scores.has(cell)) return 'ignored-hit';
  if (aligned.length > 0 && !aligned.includes(cell)) return 'missed-line';
  return ratio < 0.52 ? 'low-density' : null;
}

function detectPowerDefect(args: {
  readonly round: Round;
  readonly shots: readonly Shot[];
  readonly intel: ShotIntel;
  readonly scores: ReadonlyMap<string, number>;
  readonly hunt: ReadonlyMap<string, number>;
}): ShotDefect | null {
  const { round, shots, intel, scores, hunt } = args;
  const huntViable = shots.filter((shot) => hunt.has(shot.cell)).length;
  const targetViable = shots.filter((shot) => scores.has(shot.cell)).length;
  if (huntViable <= 1) return 'dead-pocket';
  if (intel.unresolved.length > 0 && targetViable === 0) return 'ignored-hit';
  const minWanted = round === 'pulse' ? 3 : 2;
  return targetViable < minWanted ? 'wasted-power' : null;
}

function classifySingleDefect(
  defect: ShotDefect | null,
  unresolved: boolean,
  aligned: boolean
): { readonly grade: MoveGrade; readonly loss: number } | null {
  if (defect === 'dead-pocket')
    return { grade: unresolved ? 'blunder' : 'mistake', loss: 0.45 };
  if (defect === 'ignored-hit')
    return {
      grade: aligned ? 'blunder' : 'mistake',
      loss: aligned ? 0.5 : 0.35,
    };
  if (defect === 'missed-line') return { grade: 'mistake', loss: 0.3 };
  return null;
}

function classifySingle(args: {
  readonly defect: ShotDefect | null;
  readonly sank: boolean;
  readonly forcedOnly: boolean;
  readonly unresolved: boolean;
  readonly aligned: boolean;
  readonly ratio: number;
}): { readonly grade: MoveGrade; readonly loss: number } {
  const broken = classifySingleDefect(
    args.defect,
    args.unresolved,
    args.aligned
  );
  if (broken !== null) return broken;
  if (args.forcedOnly) return { grade: 'forced', loss: 0 };
  if (args.sank)
    return args.ratio >= 0.85
      ? { grade: 'great', loss: 0 }
      : { grade: 'best', loss: 0.02 };
  if (args.ratio >= 0.999) return { grade: 'best', loss: 0 };
  if (args.ratio >= 0.78)
    return { grade: 'excellent', loss: (1 - args.ratio) * 0.25 };
  if (args.ratio >= 0.52)
    return { grade: 'good', loss: (1 - args.ratio) * 0.35 };
  return {
    grade: 'inaccuracy',
    loss: Math.min(0.28, (1 - args.ratio) * 0.4),
  };
}

function classifyPower(args: {
  readonly round: Round;
  readonly defect: ShotDefect | null;
  readonly sank: boolean;
  readonly viableCells: number;
  readonly aligned: boolean;
}): { readonly grade: MoveGrade; readonly loss: number } {
  if (args.defect === 'dead-pocket') return { grade: 'mistake', loss: 0.4 };
  if (args.defect === 'ignored-hit')
    return {
      grade: args.aligned ? 'blunder' : 'mistake',
      loss: args.aligned ? 0.48 : 0.34,
    };
  if (args.defect === 'wasted-power') return { grade: 'mistake', loss: 0.3 };
  if (args.sank || (args.round === 'pulse' && args.viableCells >= 4))
    return { grade: 'great', loss: 0 };
  return args.viableCells >= 3
    ? { grade: 'best', loss: 0 }
    : { grade: 'excellent', loss: 0.04 };
}

function bestAnchorFromPosition(
  position: string,
  intel: ShotIntel
): { readonly proposal: string; readonly round: Round; readonly cell: string } {
  const proposal =
    chooseBattleshipShot(position, 'hard', () => 0.5) ??
    densestCell(intel, () => 0.5) ??
    present(intel.legal[0], 'intel.legal[0]');
  const parsed = parseProposal(proposal);
  return {
    proposal,
    round: parsed?.round ?? 'single',
    cell: parsed?.cell ?? present(intel.legal[0], 'intel.legal[0]'),
  };
}

function isolateHitCell(intel: ShotIntel): string | null {
  for (const hit of intel.unresolved) {
    if (
      orthogonalNeighbours(hit).some(
        (neighbor) => !intel.targeted.has(neighbor)
      )
    )
      return hit;
  }
  return null;
}

function classifyShotVerdict(args: {
  readonly round: Round;
  readonly anchorCell: string;
  readonly shots: readonly Shot[];
  readonly intel: ShotIntel;
  readonly scores: ReadonlyMap<string, number>;
  readonly aligned: readonly string[];
  readonly ratio: number;
}) {
  const hunt = huntDensity(args.intel);
  const defect =
    args.round === 'single'
      ? detectSingleDefect({
          cell: args.anchorCell,
          intel: args.intel,
          scores: args.scores,
          hunt,
          aligned: args.aligned,
          ratio: args.ratio,
        })
      : detectPowerDefect({
          round: args.round,
          shots: args.shots,
          intel: args.intel,
          scores: args.scores,
          hunt,
        });
  const sank = args.shots.some((shot) => shot.outcome === 'sunk');
  const viableCells = args.shots.filter((s) => args.scores.has(s.cell)).length;
  const outcome =
    args.round === 'single'
      ? classifySingle({
          defect,
          sank,
          forcedOnly: args.intel.legal.length === 1,
          unresolved: args.intel.unresolved.length > 0,
          aligned: args.aligned.length > 0,
          ratio: args.ratio,
        })
      : classifyPower({
          round: args.round,
          defect,
          sank,
          viableCells,
          aligned: args.aligned.length > 0,
        });
  return { defect, sank, viableCells, ...outcome };
}

function diagnosisTopic(args: {
  readonly defect: ShotDefect | null;
  readonly alignedHits: boolean;
  readonly hitCount: number;
  readonly sank: boolean;
}): ShotDiagnosis['topic'] {
  if (args.defect === 'ignored-hit') {
    return args.alignedHits ? 'fleetLine' : 'fleetHit';
  }
  if (args.defect === 'missed-line') return 'fleetLine';
  if (args.alignedHits && args.hitCount > 0) return 'fleetLine';
  if (args.sank) return 'fleetSunk';
  return args.hitCount > 0 ? 'fleetHit' : 'fleetSearch';
}

function diagnosisMood(grade: MoveGrade, regret: boolean): CompanionMood {
  if (regret) return 'concerned';
  return grade === 'great' ? 'delighted' : 'pleased';
}

function isNotableDiagnosis(args: {
  readonly regret: boolean;
  readonly sank: boolean;
  readonly grade: MoveGrade;
  readonly round: Round;
  readonly viableCells: number;
}): boolean {
  return (
    args.regret ||
    args.sank ||
    args.grade === 'great' ||
    (args.round !== 'single' && args.viableCells >= 3)
  );
}

function buildShotDiagnosis(args: {
  readonly round: Round;
  readonly cell: string;
  readonly battle: BattleshipPosition;
  readonly intel: ShotIntel;
  readonly scores: ReadonlyMap<string, number>;
  readonly alignedHits: boolean;
  readonly hitCount: number;
  readonly playedSingle: number;
  readonly maxSingle: number;
  readonly ratio: number;
  readonly best: {
    readonly proposal: string;
    readonly round: Round;
    readonly cell: string;
  };
  readonly summary: ReturnType<typeof classifyShotVerdict>;
}): ShotDiagnosis {
  const { round, cell, battle, intel, scores, alignedHits, hitCount, summary } =
    args;
  const regret = isRegretted(summary.grade);
  return {
    round,
    cell,
    defect: summary.defect,
    sank: summary.sank,
    hitCount,
    alignedHits,
    isolatedHitCell: isolateHitCell(intel),
    viableCells: summary.viableCells,
    playedScore: args.playedSingle,
    bestProposal:
      summary.defect === null && args.ratio >= 0.85 && round === 'single'
        ? roundProposal('single', cell)
        : args.best.proposal,
    bestRound: args.best.round,
    bestCell: args.best.cell,
    bestScore: scores.get(args.best.cell) ?? args.maxSingle,
    grade: summary.grade,
    regret,
    notable: isNotableDiagnosis({
      regret,
      sank: summary.sank,
      grade: summary.grade,
      round,
      viableCells: summary.viableCells,
    }),
    mood: diagnosisMood(summary.grade, regret),
    topic: diagnosisTopic({
      defect: summary.defect,
      alignedHits,
      hitCount,
      sank: summary.sank,
    }),
    accuracy: Math.max(1, Math.round(100 * (1 - summary.loss))),
    firstSeatShare: hitShareBalance(battle),
    minRemainingLength: minimumRemainingLength(intel),
  };
}

function diagnoseShot(args: {
  readonly position: string;
  readonly battle: BattleshipPosition;
  readonly intel: ShotIntel;
  readonly round: Round;
  readonly shots: readonly Shot[];
  readonly anchor: Shot;
}): ShotDiagnosis {
  const { position, battle, intel, round, shots, anchor } = args;
  const scores = shotDensity(intel);
  const aligned = alignedExtensionsList(intel);
  const best = bestAnchorFromPosition(position, intel);
  const maxSingle = Math.max(0, ...scores.values());
  const playedSingle = scores.get(anchor.cell) ?? 0;
  const ratio = maxSingle > 0 ? Math.min(1, playedSingle / maxSingle) : 1;
  const summary = classifyShotVerdict({
    round,
    anchorCell: anchor.cell,
    shots,
    intel,
    scores,
    aligned,
    ratio,
  });
  return buildShotDiagnosis({
    round,
    cell: anchor.cell,
    battle,
    intel,
    scores,
    alignedHits: aligned.length > 0,
    hitCount: shots.filter((s) => s.outcome !== 'miss').length,
    playedSingle,
    maxSingle,
    ratio,
    best,
    summary,
  });
}

export function evaluateBattleshipShot(
  position: string,
  action: string
): ShotDiagnosis | null {
  const battle = readBattleshipPosition(position);
  const parsed = parseRound(action);
  if (battle === null || parsed === null || battle.winner !== null) return null;
  const anchor = parsed.shots[0];
  if (anchor === undefined) return null;
  const intel = shotIntel(battle);
  if (intel.legal.length === 0) return null;
  return diagnoseShot({
    position,
    battle,
    intel,
    round: parsed.round,
    shots: parsed.shots,
    anchor,
  });
}

export function suggestBattleshipShot(position: string): ShotSuggestion | null {
  const battle = readBattleshipPosition(position);
  if (battle === null || battle.winner !== null) return null;
  const intel = shotIntel(battle);
  if (intel.legal.length === 0) return null;
  const best = bestAnchorFromPosition(position, intel);
  const scores = shotDensity(intel);
  const aligned = alignedExtensionsList(intel);
  const area = roundCells(best.round, best.cell, intel.targeted);
  return {
    action: best.proposal,
    round: best.round,
    cell: best.cell,
    possibilities: scores.get(best.cell) ?? 0,
    alignedHits: aligned.length > 0,
    unresolvedHitCell: isolateHitCell(intel),
    minRemainingLength: minimumRemainingLength(intel),
    viableSpan: area.filter((cell) => scores.has(cell)).length,
  };
}
