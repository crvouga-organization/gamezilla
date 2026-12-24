import type { CompanionSuggestion } from '@platform/turn-game-shared/game-companion';

export type HintedBoard = {
  readonly copies: (cell: string) => number;
  readonly choices: number;
};

function stepProblems(
  hint: CompanionSuggestion,
  board: HintedBoard
): readonly string[] {
  return hint.steps.flatMap(({ message, cells }, index) => {
    const step = `step ${index + 1}`;
    const astray = cells.filter((cell) => board.copies(cell) !== 1);
    return [
      ...(message.trim() === '' ? [`${step} says nothing`] : []),
      ...(cells.length === 0 ? [`${step} marks nothing`] : []),
      ...astray.map(
        (cell) =>
          `${step} marks ${cell}, which the board shows ${board.copies(cell)} times`
      ),
    ];
  });
}

function narrowingProblems(hint: CompanionSuggestion): readonly string[] {
  const [first, second] = hint.steps;
  const last = hint.steps.at(-1);
  if (first === undefined || second === undefined || last === first)
    return ['the first step already gives the move away'];
  const wide = new Set(first.cells);
  return [
    ...(first.message.includes(hint.label) || first.cells.length <= 1
      ? ['the first step already gives the move away']
      : []),
    ...(first.cells.length > second.cells.length
      ? []
      : ['the second step does not narrow the first']),
    ...(second.cells.some((cell) => wide.has(cell))
      ? []
      : ['the second step looks somewhere else']),
  ];
}

export function hintProblems(
  hint: CompanionSuggestion | null,
  board: HintedBoard
): readonly string[] {
  if (hint === null) return ['the hint has no answer'];
  if (hint.steps.length === 0) return ['the hint has no steps'];
  return [
    ...stepProblems(hint, board),
    ...(board.choices > 1 ? narrowingProblems(hint) : []),
  ];
}
