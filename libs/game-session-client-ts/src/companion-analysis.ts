import type {
  CompanionSuggestion,
  GameCompanion,
  MoveVerdict,
} from '@pkgs/turn-game-shared-ts/game-companion';
import type { GamePresentation } from '@pkgs/turn-game-shared-ts/game-presentation';
import type {
  GameBotChoices,
  GameRules,
  GameSide,
  PlayedPosition,
  RecordedMove,
} from '@pkgs/turn-game-shared-ts/game-rules';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import type { SavedVariation } from './analysis-notebook';

export type AnalysisSource = {
  readonly notebook?:
    | { readonly owner: string; readonly record: string }
    | undefined;
  readonly bots?: GameBotChoices | undefined;
  readonly moves: readonly RecordedMove[];
  readonly viewer: GameSide | null;
  readonly rules: Pick<
    GameRules,
    'initial' | 'legal' | 'play' | 'hands' | 'setup' | 'configuration' | 'sides'
  >;
  readonly game: Pick<
    GamePresentation<JSX.Element>,
    | 'Board'
    | 'AnalysisBoard'
    | 'canFlip'
    | 'endingDescription'
    | 'sideLabel'
    | 'moveHeading'
  > & { readonly id?: string };
  readonly suggest: GameCompanion['suggest'];
};

type VariationMove = {
  readonly action: string;
  readonly played: PlayedPosition;
};

type Branch = VariationMove & {
  readonly children: Map<string, Branch>;
  selected?: Branch;
};

function recommendation(
  source: AnalysisSource,
  position: string,
  better: MoveVerdict['better']
): CompanionSuggestion | null {
  if (!better) return source.suggest(position);
  return { ...better, steps: [better.reason] };
}

function knownOpening({ moves, rules }: AnalysisSource) {
  const first = moves[0]?.before;
  if (!first) return false;
  if (first === rules.initial()) return true;
  try {
    return rules.configuration?.restart(first) === first;
  } catch {
    return false;
  }
}

function replayPrefix(
  source: AnalysisSource,
  index: number
): readonly string[] {
  const { moves } = source;
  if (!index || !knownOpening(source)) return [];
  const prefix = moves.slice(0, index).flatMap((move) => move.action ?? []);
  return prefix.length === index ? prefix : [];
}

function previousTurn(
  source: AnalysisSource,
  index: number,
  prefix: readonly string[]
) {
  if (index === 0) return knownOpening(source) ? 'white' : undefined;
  const previous = source.moves[index - 1];
  if (!previous?.action || previous.after !== source.moves[index]?.before)
    return undefined;
  const played = source.rules.play(
    previous.before,
    previous.action,
    '',
    prefix.slice(0, -1)
  );
  return played?.position === previous.after ? played.turn : undefined;
}

function newBranch(move: VariationMove): Branch {
  return { ...move, children: new Map() };
}

function tryBranch(
  replies: Map<string, Branch>,
  action: string,
  tryMove: (action: string) => PlayedPosition | null
) {
  const found = replies.get(action);
  if (found) return found;
  const played = tryMove(action);
  if (!played) return null;
  const branch = newBranch({ action, played });
  replies.set(action, branch);
  return branch;
}

function selectVariation(
  path: readonly Branch[],
  branch: Branch,
  longestLine: number
) {
  const parent = path.at(-1);
  if (parent) parent.selected = branch;
  const variation = [...path, branch];
  for (let step = path.length + 1; step < longestLine; step++) {
    const next = variation.at(-1)?.selected;
    if (!next) break;
    variation.push(next);
  }
  return variation;
}

function createTraversal() {
  let longestLine = 0;
  const [path, setPath] = createSignal<readonly Branch[]>([]);
  const [variation, setVariation] = createSignal<readonly Branch[]>([]);
  const [suggestion, setSuggestion] = createSignal<
    CompanionSuggestion | null | undefined
  >(undefined);
  const visit = (next: readonly Branch[]) => {
    setSuggestion(undefined);
    setPath(next);
  };
  const seek = (step: number) => {
    if (!Number.isInteger(step) || step < 0 || step > variation().length)
      return;
    visit(variation().slice(0, step));
  };
  function advance(branch: Branch) {
    longestLine = Math.max(longestLine, path().length + 1);
    setVariation(selectVariation(path(), branch, longestLine));
    visit([...path(), branch]);
  }
  function restore(next: readonly Branch[]) {
    longestLine = Math.max(longestLine, next.length);
    setVariation(next);
    visit(next);
  }
  return { path, variation, seek, suggestion, setSuggestion, advance, restore };
}

export type PreparedVariation = {
  readonly source: AnalysisSource;
  readonly index: number;
  readonly before: string;
  readonly path: readonly VariationMove[];
};
export type VariationEntry = SavedVariation | PreparedVariation;

export function prepareVariation(
  source: AnalysisSource,
  index: number,
  actions: readonly string[]
): PreparedVariation | null {
  const recorded = source.moves[index];
  if (!recorded || !actions.length || actions.length > 128) return null;
  const prefix = [...replayPrefix(source, index)];
  const path: VariationMove[] = [];
  try {
    for (const action of actions) {
      const last = path.at(-1)?.played;
      if (last?.winner) return null;
      const played = source.rules.play(
        last?.position ?? recorded.before,
        action,
        last?.history ?? '',
        prefix
      );
      if (!played) return null;
      path.push({ action, played });
      prefix.push(action);
    }
  } catch {
    return null;
  }
  return { source, index, before: recorded.before, path };
}

export function rehearsalLine(
  source: AnalysisSource,
  index: number,
  actions: readonly string[]
) {
  const recorded = source.moves[index];
  const checked = prepareVariation(source, index, actions);
  if (!recorded || !checked) return null;
  const root = previousTurn(source, index, replayPrefix(source, index));
  if (!root) return null;
  const variation = checked.path.map(newBranch);
  return { recorded, variation: () => variation, root };
}

function checkedPath(
  source: AnalysisSource,
  index: number,
  entry: readonly string[] | VariationEntry
) {
  if (!('before' in entry)) return prepareVariation(source, index, entry)?.path;
  if (entry.index !== index || source.moves[index]?.before !== entry.before)
    return null;
  if ('actions' in entry)
    return prepareVariation(source, index, entry.actions)?.path;
  return entry.source === source ? entry.path : null;
}

function restoreBranches(
  source: AnalysisSource,
  index: number,
  roots: Map<string, Branch>,
  restore: (path: readonly Branch[]) => void
) {
  const before = source.moves[index]?.before;
  return (entry: readonly string[] | VariationEntry) => {
    if (source.moves[index]?.before !== before) return false;
    const checked = checkedPath(source, index, entry);
    if (!checked) return false;
    const path: Branch[] = [];
    let replies = roots;
    for (const move of checked) {
      const branch = replies.get(move.action) ?? newBranch(move);
      const parent = path.at(-1);
      if (parent) parent.selected = branch;
      replies.set(move.action, branch);
      path.push(branch);
      replies = branch.children;
    }
    const last = path.at(-1);
    if (last) delete last.selected;
    restore(path);
    return true;
  };
}

export const PREVIEW_MOVES = 6;

export function variationPreview(
  source: AnalysisSource,
  index: number,
  actions: readonly string[],
  full = false
) {
  const preview = prepareVariation(
    source,
    index,
    full ? actions : actions.slice(0, PREVIEW_MOVES)
  );
  if (!preview) return null;
  const labels = preview.path.map((move) => move.played.label).join(' · ');
  return preview.path.length < actions.length ? labels + ' …' : labels;
}

export function createAnalysisLine(
  source: AnalysisSource,
  index: number,
  better: () => MoveVerdict['better']
) {
  const { moves, rules } = source;
  const recorded = moves[index];
  if (!recorded) return null;
  const actions = replayPrefix(source, index);
  const roots = new Map<string, Branch>();
  const { path, variation, seek, suggestion, setSuggestion, advance, restore } =
    createTraversal();
  const last = () => path().at(-1);
  const position = () => last()?.played.position ?? recorded.before;
  const continuation = () => {
    const next = moves[index + path().length];
    return canPlay() && next?.before === position() ? next : undefined;
  };
  const replies = () => last()?.children ?? roots;
  const canPlay = () => !last()?.played.winner;
  function tryMove(action: string) {
    const line = [...actions, ...path().map((move) => move.action)];
    const history = last()?.played.history ?? '';
    return rules.play(position(), action, history, line);
  }
  function play(action: string) {
    if (!canPlay()) return false;
    const branch = tryBranch(replies(), action, tryMove);
    if (!branch) return false;
    advance(branch);
    return true;
  }
  function suggest() {
    if (!canPlay()) return;
    const found = recommendation(source, position(), last() ? null : better());
    setSuggestion(found && tryMove(found.action) ? found : null);
  }
  return {
    source,
    index,
    restore: restoreBranches(source, index, roots, restore),
    recorded,
    continuation,
    initialSide: previousTurn(source, index, actions),
    path,
    variation,
    seek,
    position,
    canPlay,
    play,
    suggest,
    suggestion,
    played: () => last()?.played,
    lastAction: () => last()?.action ?? moves[index - 1]?.action ?? null,
    back: () => seek(path().length - 1),
    reset: () => seek(0),
    replies: () => [...replies().values()],
  };
}

export type AnalysisLine = NonNullable<ReturnType<typeof createAnalysisLine>>;
