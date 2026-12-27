import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import {
  gameSides,
  type RecordedMove,
} from '@platform/turn-game-shared/game-rules';
import {
  chosen,
  nextPick,
  pickBelow,
} from '@product/game-scenarios-harness/draws';
import type { Doubt, Playout } from './referee';
import { advance, legalAction, performedHere } from './referee';

type Check<M> = (playout: Playout<M>, pick: number) => Doubt | null;

function read<T>(reading: () => T): T | null {
  try {
    return reading();
  } catch {
    return null;
  }
}

function told(record: readonly string[], position: string): string {
  return `the record ${record.join(' ')} of ${position}`;
}

function repeatsEveryPosition<M>(
  { rules, actions, trail, position }: Playout<M>,
  pick: number
): Doubt | null {
  const ply = pickBelow(trail.length, pick);
  const expected = chosen(trail, pick);
  const got = read(() => rules.replay(actions, ply, position));
  return got === expected
    ? null
    : {
        about: 'records',
        claim: 'a record does not give back a position it went through',
        evidence: `step ${String(ply)} in ${told(actions, position)}: expected ${expected}, got ${got ?? 'a refusal'}`,
      };
}

function readsTheSameAfterARestart<M>({
  referee,
  model,
  actions,
  position,
}: Playout<M>): Doubt | null {
  const { readAfresh } = referee;
  if (readAfresh === undefined) return null;
  const { winner } = referee.verdict(model);
  const expected = JSON.stringify({
    board: referee.board(model),
    turn: winner === null ? referee.turn(model) : null,
    winner,
  });
  const afresh = read(() => readAfresh(actions, position));
  const got = JSON.stringify(
    afresh === null || afresh.winner === null
      ? afresh
      : { ...afresh, turn: null }
  );
  return got === expected
    ? null
    : {
        about: 'records',
        claim:
          'a server that has just started reads something else in a record',
        evidence: `${told(actions, position)}: expected ${expected}, got ${got}`,
      };
}

function hasOnlyItsOwnSteps<M>(
  { rules, actions, position }: Playout<M>,
  pick: number
): Doubt | null {
  const missing = [
    -1,
    pickBelow(actions.length, pick) + 0.5,
    actions.length + 1,
  ].find((ply) => read(() => rules.replay(actions, ply, position)) !== null);
  return missing === undefined
    ? null
    : {
        about: 'records',
        claim: 'a record shows a step it does not have',
        evidence: `step ${String(missing)} in ${told(actions, position)}`,
      };
}

function forgedStep<M>(playout: Playout<M>, pick: number): string | null {
  const { referee, model, position, over } = playout;
  const legal = over ? null : legalAction(playout, pick);
  const real = legal === null ? null : performedHere(playout, legal);
  if (!over && real === null) return null;
  const action = real?.action ?? null;
  return referee.forged?.(model, { position, action }, nextPick(pick)) ?? null;
}

function wrongStep<M>(playout: Playout<M>, pick: number): string | null {
  const { rules, referee, model, over } = playout;
  if (referee.forged !== undefined) return forgedStep(playout, pick);
  if (rules.hands !== undefined || rules.setup !== undefined) return null;
  const step = referee.candidate(model, pick);
  return !over && referee.allows(model, step) ? null : step;
}

function refusesWrongSteps<M>(playout: Playout<M>, pick: number): Doubt | null {
  const { rules, referee, actions, position } = playout;
  const step = wrongStep(playout, pick);
  if (step === null) return null;
  const record = [...actions, step];
  const accepted = Object.entries({
    'played on': read(() => rules.play(position, step, '', actions)),
    'read back': read(() => rules.replay(record, record.length, position)),
    'read by a server that has just started': read(
      () => referee.readAfresh?.(record, position) ?? null
    ),
  }).flatMap(([way, answer]) => (answer === null ? [] : [way]));
  return accepted.length === 0
    ? null
    : {
        about: 'records',
        claim: 'a record with a step the rules cannot give is accepted',
        evidence: `${step} is ${accepted.join(' and ')} after ${told(actions, position)}`,
      };
}

function refusesOtherHistories<M>(
  playout: Playout<M>,
  pick: number
): Doubt | null {
  const { rules, referee, actions, histories, position, over } = playout;
  const last = actions.length - 1;
  if (referee.checksHistory !== true || last < 1) return null;
  const at = pickBelow(actions.length, pick);
  const other = actions.find((action) => action !== actions[at]);
  const next = over ? null : legalAction(playout, nextPick(pick));
  const believes = (history: string, record: readonly string[]): boolean =>
    (read(() => rules.moves(position, history, record)) ?? []).length > 0 ||
    (next !== null &&
      read(() => rules.play(position, next, history, record)) !== null);
  const earlier = chosen(histories.slice(1, -1), pick);
  if (believes(earlier, []))
    return {
      about: 'records',
      claim: 'the history of another position is believed',
      evidence: `${earlier} for ${told(actions, position)}`,
    };
  if (other === undefined) return null;
  const changed = actions.map((action, step) => (step === at ? other : action));
  return believes(histories.at(-1) ?? '', changed)
    ? {
        about: 'records',
        claim: 'moves that are not the ones of the history are believed',
        evidence: `${changed.join(' ')} for ${told(actions, position)}`,
      }
    : null;
}

const RECORD_CHECKS = [
  repeatsEveryPosition,
  readsTheSameAfterARestart,
  hasOnlyItsOwnSteps,
  refusesWrongSteps,
  refusesOtherHistories,
] as const;

function refusesStrangePositions<M>(
  { rules, referee, model, position }: Playout<M>,
  pick: number
): Doubt | null {
  const strange = referee.strange?.(model, position, pick) ?? null;
  if (strange === null) return null;
  const answers = {
    recognized: rules.recognizes(strange),
    'offers moves': (read(() => rules.legal(strange)) ?? []).length > 0,
    'shows moves': (read(() => rules.moves(strange, '', [])) ?? []).length > 0,
    'takes a move':
      read(() =>
        rules.play(strange, referee.candidate(model, pick), '', [])
      ) !== null,
    'names a possible winner': gameSides(rules).some(
      (side) => read(() => rules.canWin(strange, side)) === true
    ),
  };
  const wrong = Object.entries(answers).flatMap(([answer, given]) =>
    given ? [answer] : []
  );
  return wrong.length === 0
    ? null
    : {
        about: 'positions',
        claim: 'a position the game cannot have is taken for a real one',
        evidence: `${strange}: ${wrong.join(', ')}`,
      };
}

function firstFound<M>(
  playout: Playout<M>,
  checks: readonly Check<M>[],
  pick: number
): void {
  for (const check of checks) {
    const found = check(playout, pick);
    if (found !== null) {
      playout.doubts.push(found);
      return;
    }
  }
}

export function replayTruncated<M>(playout: Playout<M>, pick: number): void {
  const { rules, actions, position, doubts } = playout;
  const kept = actions.slice(0, pickBelow(actions.length, pick));
  try {
    const shown = rules.replay(kept, actions.length, position);
    doubts.push({
      about: 'records',
      claim: 'a missing move was replayed from an incomplete record',
      evidence: `got ${shown} at ply ${String(actions.length)} from ${told(kept, position)}`,
    });
  } catch (error) {
    if (
      !(
        error instanceof Error &&
        /^Invalid .+ replay position$/.test(error.message)
      )
    )
      throw error;
  }
  const restored = rules.replay(actions, actions.length, position);
  if (restored !== position)
    doubts.push({
      about: 'records',
      claim:
        'the complete record no longer restores the game after a failed read',
      evidence: `${told(actions, position)} gave ${restored}`,
    });
  playout.truncatedReads++;
  playout.note = 'retried a truncated record';
}

export function reread<M>(playout: Playout<M>, pick: number): void {
  const { actions, remembers } = playout;
  firstFound(
    playout,
    [
      ...(remembers && actions.length > 0 ? RECORD_CHECKS : []),
      refusesStrangePositions,
    ],
    pick
  );
  playout.note = 'read again';
}

export function prepare<M>(playout: Playout<M>, pick: number): void {
  const { rules, referee, model, position } = playout;
  const { prepared } = referee;
  if (prepared === undefined) return;
  const setup = prepared.candidate(model, pick);
  const accepted = read(() => rules.setup?.accept(setup, position) ?? null);
  const expected = prepared.allows(model, setup)
    ? prepared.reads(setup)
    : 'a refusal';
  const got = accepted === null ? 'a refusal' : prepared.reads(accepted);
  playout.note = got === 'a refusal' ? 'not ready' : 'ready';
  if (got !== expected)
    playout.doubts.push({
      about: 'preparation',
      claim:
        'a secret preparation is not accepted exactly when it keeps the rules',
      evidence: `${setup} at ${position}: expected ${expected}, got ${got}`,
    });
}

export function copyPlayout<M>(playout: Playout<M>): Playout<M> {
  return {
    ...playout,
    actions: [...playout.actions],
    trail: [...playout.trail],
    histories: [...playout.histories],
    doubts: [],
  };
}

export function checkRecoveredRecord<M>(
  { actions, trail }: Playout<M>,
  moves: readonly RecordedMove[],
  lastPosition: string
): void {
  if (moves.length !== actions.length)
    throw new BrokenContract(
      'the recovered record does not list every accepted move once',
      `${String(actions.length)} moves accepted, ${String(moves.length)} shown`
    );
  for (const [index, move] of moves.entries()) {
    const after =
      index + 1 === actions.length ? lastPosition : trail[index + 1];
    if (
      move.before !== trail[index] ||
      move.after !== after ||
      (move.action !== undefined && move.action !== actions[index])
    )
      throw new BrokenContract(
        'a recovered move does not show the transition that was played',
        `move ${String(index + 1)} of ${String(actions.length)}`
      );
  }
}

export function nextLegalAction<M>(playout: Playout<M>): string {
  const action = legalAction(playout, playout.actions.length);
  if (action === null)
    throw new BrokenContract(
      'there is no way to continue the recovered game',
      `after ${String(playout.actions.length)} moves`
    );
  return action;
}

function checkPlayout<M>(playout: Playout<M>): void {
  const [doubt] = playout.doubts;
  if (doubt !== undefined)
    throw new BrokenContract(doubt.claim, doubt.evidence);
  const { rules, actions, position } = playout;
  checkRecoveredRecord(
    playout,
    rules.moves(position, '', [...actions]),
    position
  );
}

export function recoverRecord<M>(surface: Playout<M>): void {
  const copy = copyPlayout(surface);
  const { rules, actions } = copy;
  copy.position = rules.replay([...actions], actions.length, surface.position);
  if (copy.position !== surface.position)
    throw new BrokenContract(
      'the recovered record no longer reaches the last accepted position',
      `after ${String(actions.length)} moves`
    );
  checkPlayout(copy);
  if (copy.over) return;
  advance(copy, nextLegalAction(copy));
  checkPlayout(copy);
}
