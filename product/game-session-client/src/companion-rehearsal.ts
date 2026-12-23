import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { createSignal, untrack } from 'solid-js';
import type { AnalysisLine } from './companion-analysis';

type Line = { recorded: AnalysisLine['recorded']; variation: () => Variation };
type Variation = ReturnType<AnalysisLine['variation']>;
export type RehearsalResult = 'clean' | 'help';

export function variationSide(
  variation: Variation,
  index: number,
  root: GameSide | undefined
) {
  return variation[index - 1]?.played.turn ?? root;
}

export function rehearsalSides(variation: Variation, root: GameSide) {
  const sides = new Set<GameSide>();
  for (let index = 0; index < variation.length; index++) {
    const side = variationSide(variation, index, root);
    if (side) sides.add(side);
  }
  return [...sides];
}

function snapshot(original: Line, root: GameSide, player: GameSide) {
  const variation = untrack(original.variation);
  const moves = variation.map(({ action, played }, index) => ({
    action,
    played,
    side: variationSide(variation, index, root),
  }));
  function nextTurn(from: number) {
    for (let i = from; i < moves.length; i++) {
      if (moves[i]?.side === player) return i;
    }
    return moves.length;
  }
  return { moves, nextTurn, first: nextTurn(0) };
}

function roundResult(onResult?: (kind: RehearsalResult) => void) {
  const [assisted, setAssisted] = createSignal(false);
  let recorded = false;
  function record(kind: RehearsalResult) {
    if (recorded) return;
    recorded = true;
    setAssisted(kind === 'help');
    onResult?.(kind);
  }
  function reset() {
    recorded = false;
    setAssisted(false);
  }
  return { assisted, record, reset };
}

export function createRehearsal(
  original: Line,
  root: GameSide,
  player: GameSide = root,
  onResult?: (kind: RehearsalResult) => void
) {
  const before = original.recorded.before;
  const { moves, nextTurn, first } = snapshot(original, root, player);
  const [step, setStep] = createSignal(first);
  const [wrong, setWrong] = createSignal(false);
  const [revealed, setRevealed] = createSignal(false);
  const result = roundResult(onResult);
  const last = () => moves[step() - 1];
  let cursor = first;
  function advance(index: number) {
    cursor = index;
    setStep(index);
    setWrong(false);
    setRevealed(false);
  }
  function play(action: string) {
    const move = moves[cursor];
    if (!move) return false;
    if (action !== move.action) {
      setWrong(true);
      result.record('help');
      return false;
    }
    advance(nextTurn(cursor + 1));
    if (cursor === moves.length) result.record('clean');
    return true;
  }
  function reveal() {
    if (!moves[cursor]) return;
    setWrong(false);
    setRevealed(true);
    result.record('help');
  }
  function retry() {
    advance(first);
    result.reset();
  }
  return {
    player,
    first,
    summary: () => moves.map((move) => move.played.label).join(' · '),
    position: () => last()?.played.position ?? before,
    lastAction: () => last()?.action ?? null,
    step,
    total: moves.length,
    complete: () => step() === moves.length,
    assisted: result.assisted,
    wrong,
    revealed,
    expected: () => moves[step()],
    play,
    reveal,
    retry,
  };
}

export type Rehearsal = ReturnType<typeof createRehearsal> & {
  queued?: boolean;
};
