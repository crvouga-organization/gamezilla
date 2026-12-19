import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { createSignal, untrack } from 'solid-js';
import type { AnalysisLine } from './companion-analysis';

function selectedVariation(original: AnalysisLine, root: GameSide) {
  const moves = untrack(original.variation).map(({ action, played }) => ({
    action,
    played,
  }));
  function nextTurn(from: number) {
    for (let i = from; i < moves.length; i++) {
      if (moves[i]?.played.turn === root) return i + 1;
    }
    return moves.length;
  }
  return { moves, nextTurn };
}

export function createRehearsal(original: AnalysisLine, root: GameSide) {
  const before = original.recorded.before;
  const { moves, nextTurn } = selectedVariation(original, root);
  const [step, setStep] = createSignal(0);
  const [wrong, setWrong] = createSignal(false);
  const [revealed, setRevealed] = createSignal(false);
  const [assisted, setAssisted] = createSignal(false);
  const last = () => moves[step() - 1];
  let cursor = 0;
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
      setAssisted(true);
      return false;
    }
    advance(nextTurn(cursor));
    return true;
  }
  function reveal() {
    if (!moves[cursor]) return;
    setWrong(false);
    setAssisted(true);
    setRevealed(true);
  }
  function retry() {
    advance(0);
    setAssisted(false);
  }
  return {
    position: () => last()?.played.position ?? before,
    lastAction: () => last()?.action ?? null,
    step,
    total: moves.length,
    complete: () => step() === moves.length,
    assisted,
    wrong,
    revealed,
    expected: () => moves[step()],
    play,
    reveal,
    retry,
  };
}
