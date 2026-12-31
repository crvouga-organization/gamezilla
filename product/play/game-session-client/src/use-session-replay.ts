import { createSteadyEffect } from '@platform/clock-client/steady';
import type {
  GameRules,
  RecordedMove,
  TurnGames,
} from '@platform/turn-game-shared/game-rules';
import {
  assertGameSessionPosition,
  gameSessionPositionAt,
} from '@product/game-session-shared/game-session-position';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { createMemo, createSignal, onCleanup } from 'solid-js';
import { historyPublicLog, playedThrough } from './history-public-log';
import {
  openReplayActor,
  type ReplaySource,
  sessionSource,
} from './replay-actor';

type Replay = {
  game: GameSession;
  source: ReplaySource;
  moves: readonly RecordedMove[] | undefined;
  log: readonly RecordedMove[];
  remote: boolean;
};

type Loaded = Pick<Replay, 'game' | 'source'> & {
  moves?: readonly RecordedMove[];
};

function useLine(
  game: () => GameSession | null,
  rules: TurnGames,
  turns: () => GameRules | null | undefined
) {
  const [ready, setReady] = createSignal<Loaded | null>(null);
  const request = () => ({ chosen: game(), available: turns() });
  createSteadyEffect(request, ({ chosen, available }) => {
    setReady(null);
    if (!chosen) return;
    const source = sessionSource(chosen);
    const actor = source.actions.length && available ? openReplayActor() : null;
    const fallback = () => setReady({ game: chosen, source });
    if (!actor) {
      fallback();
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    void actor
      .ask({ kind: 'review', game: source, sides: chosen.sides }, { signal })
      .then(
        (result) => {
          if (signal.aborted) return;
          const moves = result[0];
          if (!moves || typeof moves === 'string' || result.length !== 1) {
            fallback();
            return;
          }
          setReady({ game: chosen, source, moves });
        },
        () => {
          if (!signal.aborted) fallback();
        }
      )
      .finally(actor.stop);
    return () => {
      controller.abort();
      actor.stop();
    };
  });
  return createMemo((): Replay | null => {
    const loaded = ready();
    if (!loaded || loaded.game !== game()) return null;
    const { fen, actions } = loaded.source;
    if (!loaded.moves) assertGameSessionPosition(loaded.game, rules);
    const moves = loaded.moves ?? turns()?.moves(fen, '', actions);
    const log = moves
      ? historyPublicLog({ moves, actions, position: fen, matched: false })
      : [];
    return { ...loaded, moves, log, remote: !!loaded.moves };
  });
}

type Selection = { replay: Replay; ply: number; fen: string };

function checkpoint(replay: Replay, ply: number) {
  const { game, log } = replay;
  if (ply === game.moves.length) return game.fen;
  return ply === 0 ? log[0]?.before : log[ply - 1]?.after;
}

type Pending = { replay: Replay; stop: () => void };

function useRemoteSeek() {
  const [reply, publish] = createSignal<Selection | null>(null);
  const [failed, setFailed] = createSignal<Replay | null>(null);
  let pending: Pending | undefined;
  function stop() {
    pending?.stop();
    pending = undefined;
  }
  onCleanup(stop);
  function run(replay: Replay, target: number) {
    if (pending?.replay === replay) return;
    stop();
    const actor = openReplayActor();
    if (!actor) {
      setFailed(replay);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    pending = {
      replay,
      stop: () => {
        controller.abort();
        actor.stop();
      },
    };
    void actor
      .ask(
        {
          kind: 'review',
          game: replay.source,
          sides: replay.game.sides,
          ply: target,
        },
        { signal }
      )
      .then(
        (fen) => {
          if (signal.aborted) return;
          stop();
          if (typeof fen === 'string') publish({ replay, ply: target, fen });
          else setFailed(replay);
        },
        () => {
          if (signal.aborted) return;
          stop();
          setFailed(replay);
        }
      );
  }
  return { run, stop, reply, failed };
}

function useSelection(
  line: () => Replay | null,
  ply: () => number,
  rules: TurnGames
) {
  const remote = useRemoteSeek();
  const request = createMemo(() => {
    const replay = line();
    if (!replay) return null;
    const target = ply();
    const immediate = checkpoint(replay, target);
    if (immediate !== undefined) return { replay, ply: target, fen: immediate };
    if (!replay.remote || remote.failed() === replay)
      return {
        replay,
        ply: target,
        fen:
          gameSessionPositionAt(replay.game, target, rules) ?? replay.game.fen,
      };
    const reply = remote.reply();
    const fen =
      reply?.replay === replay && reply.ply === target ? reply.fen : undefined;
    return { replay, ply: target, fen };
  });
  createSteadyEffect(
    () => ({ selection: request(), answered: remote.reply() }),
    ({ selection }) => {
      if (!selection || selection.fen !== undefined) return remote.stop();
      remote.run(selection.replay, selection.ply);
    }
  );
  return createMemo<Selection | null>((previous) => {
    const current = request();
    if (!current) return null;
    if (current.fen !== undefined) return { ...current, fen: current.fen };
    return previous?.replay === current.replay ? previous : null;
  });
}

function retainedSelection(
  previous: Selection | null | undefined,
  game: GameSession | null,
  ply: number
): Selection | null {
  if (!previous || !game || previous.ply !== ply) return null;
  const { replay } = previous;
  const actions = replay.source.actions;
  return replay.game.id === game.id &&
    actions.length < game.moves.length &&
    actions.every((action, index) => action === game.moves[index]?.uci)
    ? previous
    : null;
}

export function useSessionReplay(
  game: () => GameSession | null,
  displayedPly: () => number,
  rules: TurnGames
) {
  const turns = createMemo(() => {
    const chosen = game();
    return chosen && rules.turnsForPosition(chosen.fen);
  });
  const line = useLine(game, rules, turns);
  const resolved = useSelection(line, displayedPly, rules);
  const selection = createMemo<Selection | null>(
    (previous) =>
      resolved() ?? retainedSelection(previous, game(), displayedPly())
  );
  const boardPly = createMemo(
    () => selection()?.ply ?? game()?.moves.length ?? 0
  );
  return {
    turns,
    fen: createMemo(() => selection()?.fen ?? game()?.fen ?? ''),
    recordedMoves: createMemo(() => line()?.moves),
    playedMoves: createMemo(() =>
      playedThrough(selection()?.replay.log ?? [], boardPly())
    ),
    lastAction: createMemo(() => game()?.moves[boardPly() - 1]?.uci ?? null),
    boardPly,
  };
}
