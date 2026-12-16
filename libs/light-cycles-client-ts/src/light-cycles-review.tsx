import { gateExit } from '@libs/light-cycles-shared-ts/light-cycles-course';
import {
  type LightCyclesHeading,
  legalHeadings,
  stepCell,
} from '@libs/light-cycles-shared-ts/light-cycles-heading';
import {
  createSpaceTactics,
  type VoronoiReport,
} from '@libs/light-cycles-shared-ts/light-cycles-space';
import type {
  LightCyclesCrash,
  LightCyclesRider,
  LightCyclesState,
} from '@libs/light-cycles-shared-ts/light-cycles-state';
import { t } from '@lingui/core/macro';
import type {
  CompanionHabits,
  CompanionMood,
  CompanionRemark,
  CompanionSuggestion,
  CompanionWords,
  GameCompanion,
  MoveGrade,
  MoveVerdict,
  RecapRequest,
  ReviewRequest,
} from '@pkgs/turn-game-shared-ts/game-companion';
import type {
  GameSide,
  RecordedMove,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { decodeLightCycles } from './light-cycles-decode';
import { clearCells, riderName } from './light-cycles-view';

const tactics = createSpaceTactics();

function headingLabel(heading: LightCyclesHeading): string {
  switch (heading) {
    case 'up':
      return t`Turn up`;
    case 'right':
      return t`Turn right`;
    case 'down':
      return t`Turn down`;
    case 'left':
      return t`Turn left`;
  }
}

function bestExitFor(
  state: LightCyclesState,
  rider: LightCyclesRider
): {
  readonly heading: LightCyclesHeading;
  readonly report: VoronoiReport;
  readonly score: number;
} | null {
  let picked: {
    readonly heading: LightCyclesHeading;
    readonly report: VoronoiReport;
    readonly score: number;
  } | null = null;
  for (const heading of legalHeadings(rider.heading)) {
    const target = gateExit(state, stepCell(rider, heading));
    const report = tactics(state, rider, target);
    if (!report.open) continue;
    const rival =
      report.rivalCount <= 1
        ? report.rivalMax
        : 0.65 * report.rivalMax + 0.35 * (report.rivalSum / report.rivalCount);
    const score =
      (report.isolated ? report.chamberCapacity : report.myTerritory) -
      rival +
      report.chamberCapacity * 0.25 -
      report.pinchThreat * 2;
    if (picked === null || score > picked.score) {
      picked = { heading, report, score };
    }
  }
  return picked;
}

function seatStrengths(state: LightCyclesState): number[] {
  const weights: number[] = [];
  for (let i = 0; i < state.seats.length; i += 1) {
    const needed = Math.max(1, state.targetScore - (state.scores[i] ?? 0));
    weights.push(Math.exp(-needed * 0.9));
  }
  return weights;
}

function liveTerritoryShare(state: LightCyclesState): number {
  const base = 1 / Math.max(2, state.seats.length);
  const firstRider = state.riders[0];
  if (state.phase !== 'running' || firstRider === undefined) return base;
  if (!firstRider.alive) return 0.04;
  const best = bestExitFor(state, firstRider);
  if (best === null) return 0.06;
  const mine = best.report.myTerritory;
  const total = mine + best.report.rivalSum;
  return total > 0 ? Math.max(0.05, Math.min(0.95, mine / total)) : base;
}

function firstSeatShare(state: LightCyclesState): number {
  const n = Math.max(2, state.seats.length);
  if (state.result !== null) {
    if (state.result.winner === 'white') return 1;
    if (state.result.winner === 'draw') return 1 / n;
    return 0;
  }
  const weights = seatStrengths(state);
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  const scoreShare = totalWeight > 0 ? (weights[0] ?? 0) / totalWeight : 1 / n;
  const boardShare = liveTerritoryShare(state);
  const blended =
    state.phase === 'running'
      ? scoreShare * 0.65 + boardShare * 0.35
      : scoreShare;
  return Math.max(0.04, Math.min(0.96, blended));
}

function topicForCrash(cause: LightCyclesCrash['cause']): string {
  switch (cause) {
    case 'wall':
      return 'cycleTurn';
    case 'contested':
      return 'cycleClash';
    default:
      return 'cycleTrail';
  }
}

function crashMessage(name: string, cause: LightCyclesCrash['cause']): string {
  switch (cause) {
    case 'wall':
      return t`${name} hit a wall while an open turn remained available.`;
    case 'contested':
      return t`${name} collided on a contested square instead of taking the safer lane.`;
    case 'retired':
      return t`${name} stepped out with open lane room available.`;
    default:
      return t`${name} ran into a trail while an open exit stayed available.`;
  }
}

type VerdictDetails = {
  readonly side: GameSide;
  readonly grade: MoveGrade;
  readonly accuracy: number;
  readonly mood: CompanionMood;
  readonly topic: string;
  readonly tone: CompanionRemark['tone'];
  readonly message: string;
  readonly better: MoveVerdict['better'];
};

function assessCrash(
  before: LightCyclesState,
  crash: LightCyclesCrash
): VerdictDetails {
  const name = riderName(crash.seat);
  const rider = before.riders.find((one) => one.seat === crash.seat);
  const safeExit = rider?.alive ? bestExitFor(before, rider) : null;
  const topic = topicForCrash(crash.cause);
  if (safeExit !== null && safeExit.report.chamberCapacity >= 10) {
    const exitLabel = headingLabel(safeExit.heading);
    const reason = t`There were ${safeExit.report.chamberCapacity} reachable cells open on that turn.`;
    return {
      side: crash.seat,
      grade: crash.cause === 'wall' ? 'blunder' : 'mistake',
      accuracy: crash.cause === 'wall' ? 40 : 54,
      mood: 'concerned',
      topic,
      tone: 'critique',
      message: crashMessage(name, crash.cause),
      better: { action: safeExit.heading, label: exitLabel, reason },
    };
  }
  return {
    side: crash.seat,
    grade: 'forced',
    accuracy: 72,
    mood: 'thinking',
    topic,
    tone: 'guide',
    message: t`${name} ran out of open lane room in that exchange.`,
    better: null,
  };
}

function assessRoundWin(
  before: LightCyclesState,
  after: LightCyclesState,
  winner: GameSide
): VerdictDetails {
  const name = riderName(winner);
  const rider = before.riders.find((one) => one.seat === winner);
  const best = rider?.alive ? bestExitFor(before, rider) : null;
  const multiElim = after.crashes.length - before.crashes.length >= 2;
  if (after.result !== null || multiElim) {
    return {
      side: winner,
      grade: 'brilliant',
      accuracy: 98,
      mood: 'delighted',
      topic: 'cycleRound',
      tone: 'praise',
      message:
        after.result !== null
          ? t`${name} sealed the match by claiming the open arena.`
          : t`${name} outlasted multiple rivals to take the round.`,
      better: null,
    };
  }
  const strongLead =
    best !== null && best.report.myTerritory > best.report.rivalMax;
  return {
    side: winner,
    grade: strongLead ? 'great' : 'best',
    accuracy: strongLead ? 94 : 88,
    mood: 'pleased',
    topic: strongLead ? 'cycleSpace' : 'cycleRound',
    tone: 'praise',
    message: strongLead
      ? t`${name} carved out the larger territory to lock down round ${after.round}.`
      : t`${name} survived to win round ${after.round}.`,
    better: null,
  };
}

function selectVerdictDetails(
  before: LightCyclesState,
  after: LightCyclesState
): VerdictDetails {
  const ended = after.phase === 'round-over' || after.phase === 'completed';
  if (ended && after.roundWinner !== null && after.roundWinner !== 'draw')
    return assessRoundWin(before, after, after.roundWinner);
  const newestCrash =
    after.crashes.length > before.crashes.length
      ? after.crashes[after.crashes.length - 1]
      : undefined;
  if (newestCrash !== undefined) return assessCrash(before, newestCrash);
  return {
    side: 'white',
    grade: 'good',
    accuracy: 80,
    mood: 'calm',
    topic: 'cycleSpace',
    tone: 'guide',
    message: t`Round ${before.round} ended in a shared draw.`,
    better: null,
  };
}

function judgeMilestone(move: RecordedMove, ply: number): MoveVerdict | null {
  const before = decodeLightCycles(move.before);
  const after = decodeLightCycles(move.after);
  if (before === null || after === null) return null;
  const details = selectVerdictDetails(before, after);
  const score = after.scores.join('–');
  const remarks: readonly CompanionRemark[] = [
    {
      topic: details.topic,
      minimumTurns: 0,
      tone: details.tone,
      mood: details.mood,
      lines: [details.message],
    },
  ];
  return {
    ply,
    side: details.side,
    label: move.label || score,
    grade: details.grade,
    firstSeatShare: firstSeatShare(after),
    score,
    accuracy: details.accuracy,
    better: details.better,
    remarks,
    message: details.message,
    mood: details.mood,
  };
}

function suggestHeading(position: string): CompanionSuggestion | null {
  const state = decodeLightCycles(position);
  if (state?.phase !== 'running') return null;
  const active = state.riders.find((one) => one.alive);
  if (active === undefined) return null;
  const best = bestExitFor(state, active);
  if (best === null) return null;
  const label = headingLabel(best.heading);
  const step = best.report.isolated
    ? t`${label} preserves ${best.report.chamberCapacity} chamber cells.`
    : t`${label} claims ${best.report.myTerritory} Voronoi cells.`;
  return { action: best.heading, label, steps: [step] };
}

function cycleReading(id: string): CompanionWords {
  switch (id) {
    case 'cycleTurn':
      return {
        message: t`Turn one square earlier near walls so tight corners never lock your lane.`,
        mood: 'thinking',
      };
    case 'cycleTrail':
      return {
        message: t`Check pocket exits before committing inside trails so you do not trap yourself.`,
        mood: 'curious',
      };
    case 'cycleClash':
      return {
        message: t`Give contested intersections wider berth when multiple riders converge.`,
        mood: 'concerned',
      };
    case 'cycleRound':
      return {
        message: t`Cutting a rival off into a smaller pocket wins the round cleanly.`,
        mood: 'pleased',
      };
    default:
      return {
        message: t`Claim the larger open side early and coil evenly along walls inside closed pockets.`,
        mood: 'calm',
      };
  }
}

function cycleOutlook(position: string, viewer: GameSide): CompanionRemark {
  const state = decodeLightCycles(position);
  if (state === null) {
    return {
      topic: 'cycleSpace',
      minimumTurns: 0,
      tone: 'guide',
      mood: 'calm',
      lines: [t`Steer toward open territory and keep an exit lane.`],
    };
  }
  const rider = state.riders.find((one) => one.seat === viewer);
  if (rider === undefined || !rider.alive) {
    return {
      topic: 'cycleTrail',
      minimumTurns: 0,
      tone: 'guide',
      mood: 'kind',
      lines: [t`Watch the open gaps to plan cleaner cutoffs next round.`],
    };
  }
  const best = bestExitFor(state, rider);
  if (best !== null && best.report.myTerritory < best.report.rivalMax * 0.75) {
    return {
      topic: 'cycleSpace',
      minimumTurns: 0,
      tone: 'guide',
      mood: 'thinking',
      lines: [
        t`Rivals hold more space right now. Look for an early cutoff lane.`,
      ],
    };
  }
  return {
    topic: 'cycleRound',
    minimumTurns: 0,
    tone: 'praise',
    mood: 'pleased',
    lines: [t`Solid space share across the arena. Keep expanding steadily.`],
  };
}

function cycleWatch(position: string): readonly CompanionRemark[] {
  const state = decodeLightCycles(position);
  if (state?.phase !== 'running') return [];
  const remarks: CompanionRemark[] = [];
  for (const rider of state.riders) {
    if (!rider.alive) continue;
    if (clearCells(state, rider.x, rider.y, rider.heading) <= 2) {
      remarks.push({
        topic: 'cycleTurn',
        subject: rider.seat,
        minimumTurns: 0,
        tone: 'guide',
        mood: 'concerned',
        lines: [
          t`${riderName(rider.seat)} has two or fewer clear squares ahead.`,
        ],
      });
      break;
    }
  }
  return remarks;
}

function cycleRecap({ outcome, verdicts }: RecapRequest): CompanionWords {
  const strong = verdicts.filter(
    (entry) =>
      entry.grade === 'brilliant' ||
      entry.grade === 'great' ||
      entry.grade === 'best'
  ).length;
  if (outcome === 'won') {
    return {
      message:
        strong > 0
          ? t`Victory secured with ${strong} decisive space cutoffs.`
          : t`Clean survival carried the match.`,
      mood: 'delighted',
    };
  }
  if (outcome === 'lost') {
    return {
      message: t`Good run. Protect wide chamber space before sealing corners.`,
      mood: 'kind',
    };
  }
  return {
    message: t`Arena review ready across ${verdicts.length} round moments.`,
    mood: 'calm',
  };
}

function createCycleReviewer(request: ReviewRequest) {
  const start = Math.max(0, request.from ?? 0);
  const verdicts: MoveVerdict[] = [];
  for (let index = start; index < request.moves.length; index += 1) {
    const move = request.moves[index];
    if (move === undefined) continue;
    const verdict = judgeMilestone(move, index + 1);
    if (verdict !== null) verdicts.push(verdict);
  }
  let cursor = 0;
  return {
    total: verdicts.length,
    think: () => false,
    next: () => {
      if (cursor >= verdicts.length) return null;
      const verdict = verdicts[cursor] ?? null;
      cursor += 1;
      return verdict;
    },
  };
}

export const lightCyclesCompanion: GameCompanion = {
  review: createCycleReviewer,
  suggest: suggestHeading,
  greet: (_habits: CompanionHabits) => ({
    topic: 'cycleSpace',
    minimumTurns: 0,
    tone: 'guide',
    mood: 'calm',
    lines: [t`Claim open territory early and keep an escape lane.`],
  }),
  watch: cycleWatch,
  outlook: cycleOutlook,
  reading: cycleReading,
  recap: cycleRecap,
};
