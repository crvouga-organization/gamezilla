import { companionSearch } from '@product/game-analysis-shared/companion-search';
import { type ConnectFour, decodeConnectFour } from './connect-four';
import { type DropEvaluation, evaluateDrops } from './connect-four-bot';
import { isDefaultConfig } from './connect-four-config';
import { type EndgameChoice, exactEndgame } from './connect-four-endgame';
import { connectFourBots } from './connect-four-rules';
import type { ConnectFourStep } from './connect-four-steps';
import { evaluateVariantSteps } from './connect-four-variant-bot';

export type Choice = DropEvaluation & ConnectFourStep;
export function choicesFor(game: ConnectFour, depth: 3 | 5): Choice[] {
  if (!isDefaultConfig(game.config)) return evaluateVariantSteps(game);
  return evaluateDrops(game, depth).map((drop) => ({
    ...drop,
    kind: 'drop',
  }));
}

export type Analysis =
  | { exact: true; choices: EndgameChoice[] }
  | { exact: false; choices: Choice[] };

export function analyzeConnectFour(
  position: string,
  mode: 'quick' | 'standard' | 'finished' | 'hint'
): Analysis {
  const game = decodeConnectFour(position);
  const exact = mode === 'finished' ? exactEndgame(game) : null;
  return exact
    ? { exact: true, choices: exact }
    : { exact: false, choices: choicesFor(game, mode === 'quick' ? 3 : 5) };
}

function validDrop(value: object) {
  return (
    'kind' in value &&
    (value.kind === 'drop' || value.kind === 'pop') &&
    'column' in value &&
    Number.isSafeInteger(value.column) &&
    'score' in value &&
    Number.isFinite(value.score)
  );
}

function validChoice(value: unknown, exact: boolean) {
  if (
    !value ||
    typeof value !== 'object' ||
    !('forced' in value) ||
    !validDrop(value)
  )
    return false;
  return validScore(value, exact);
}

function validScore(value: { forced: unknown }, exact: boolean) {
  const decisive = value.forced === 'win' || value.forced === 'loss';
  if (exact)
    return !('mateInPlies' in value) && (decisive || value.forced === 'draw');
  return (
    (decisive || value.forced === null) &&
    'mateInPlies' in value &&
    (value.mateInPlies === null || Number.isSafeInteger(value.mateInPlies))
  );
}

function valid(value: unknown): value is Analysis {
  if (
    !value ||
    typeof value !== 'object' ||
    !('exact' in value) ||
    typeof value.exact !== 'boolean'
  )
    return false;
  const { exact } = value;
  return (
    'choices' in value &&
    Array.isArray(value.choices) &&
    value.choices.every((choice: unknown) => validChoice(choice, exact))
  );
}

export const connectFourSearch = companionSearch({
  name: 'connect-four-analysis',
  valid,
  evaluate: analyzeConnectFour,
  reply: (position, strength) =>
    connectFourBots.choose(position, strength, () => 0, null),
});
