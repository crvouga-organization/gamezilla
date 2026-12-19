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

export type AnalysisSource = {
  readonly bots?: GameBotChoices | undefined;
  readonly moves: readonly RecordedMove[];
  readonly viewer: GameSide | null;
  readonly rules: Pick<GameRules, 'initial' | 'legal' | 'play'>;
  readonly game: Pick<
    GamePresentation<JSX.Element>,
    'Board' | 'canFlip' | 'endingDescription' | 'sideLabel' | 'moveHeading'
  > & { readonly id?: string };
  readonly suggest: GameCompanion['suggest'];
};

type Branch = {
  readonly action: string;
  readonly played: PlayedPosition;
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

function replayPrefix(
  source: AnalysisSource,
  index: number
): readonly string[] {
  const { moves, rules } = source;
  if (moves[0]?.before !== rules.initial()) return [];
  const prefix = moves.slice(0, index).flatMap((move) => move.action ?? []);
  return prefix.length === index ? prefix : [];
}

function previousTurn(
  source: AnalysisSource,
  index: number,
  prefix: readonly string[]
) {
  if (index === 0 && source.moves[0]?.before === source.rules.initial())
    return 'white';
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

function tryBranch(
  replies: Map<string, Branch>,
  action: string,
  tryMove: (action: string) => PlayedPosition | null
) {
  const found = replies.get(action);
  if (found) return found;
  const played = tryMove(action);
  if (!played) return null;
  const branch: Branch = { action, played, children: new Map() };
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
  return { path, variation, seek, suggestion, setSuggestion, advance };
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
  const { path, variation, seek, suggestion, setSuggestion, advance } =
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
