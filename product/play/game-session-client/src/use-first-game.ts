import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { deviceChoices } from '@platform/kv-client/device-choices';
import { jsonKvCodec } from '@platform/kv-shared/kv-state-codec';
import { useLessonOffer } from '@product/quick-play-client/lesson-offer-context';
import { useGamesRegistry } from '@product/spaces-client/games-registry-context';
import { useGamePresentation } from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import type { GameSessionScreenModel } from './use-game-session-screen';

const KEY = asKeyword('game-session.play-bots/first-games');
type FirstGames = Record<string, string>;

const codec = jsonKvCodec<FirstGames>(
  KEY,
  (value): value is FirstGames =>
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((id) => typeof id === 'string')
);

const useFirstGames = deviceChoices(KEY, codec);

type Offered = { readonly gameId: string; readonly lesson: boolean };

export function settleLessonOffer(facts: {
  readonly gameId: string;
  readonly first: string | undefined;
  readonly learned: boolean | undefined;
  readonly drawn: boolean;
}): Offered | null {
  const { gameId, first, learned, drawn } = facts;
  if (learned === undefined) return drawn ? { gameId, lesson: false } : null;
  const firstGame = first === undefined && !learned;
  return { gameId, lesson: firstGame || first === gameId };
}

function useDrawnGame(
  playing: Accessor<string | undefined>
): Accessor<string | undefined> {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  const [drawn, setDrawn] = createSignal<string | undefined>(undefined);
  createSteadyEffect(playing, (gameId) => {
    if (gameId === undefined || timers === undefined) return undefined;
    if (!frame?.synchronizedWithPaint) return undefined;
    return afterPaint(frame, timers, () => {
      setDrawn(gameId);
    });
  });
  return drawn;
}

export function useFirstGameLesson(
  model: Pick<GameSessionScreenModel, 'current' | 'mySide' | 'myId'>
): Accessor<(() => void) | undefined> {
  const lesson = useLessonOffer();
  const games = useGamesRegistry();
  const presentation = useGamePresentation();
  const { choices, save, hydrated } = useFirstGames();
  const played = createMemo(() => {
    const game = model.current();
    if (
      game === null ||
      game.mode !== 'vs-bot' ||
      game.status !== 'active' ||
      model.mySide() === null
    )
      return null;
    const { id } = presentation(game.fen);
    const family = games.find((entry) => entry.id === id)?.family ?? id;
    return { gameId: game.id, scope: JSON.stringify([model.myId(), family]) };
  });
  const drawn = useDrawnGame(createMemo(() => played()?.gameId));
  const offered = createMemo<Offered | null>((before) => {
    const now = played();
    if (now === null) return before ?? null;
    if (before?.gameId === now.gameId) return before;
    if (lesson === null) return null;
    const known = hydrated() && lesson.ready();
    return settleLessonOffer({
      gameId: now.gameId,
      first: known ? choices()[now.scope] : undefined,
      learned: known ? lesson.learned() : undefined,
      drawn: drawn() === now.gameId,
    });
  });
  createSteadyEffect(
    () => {
      const now = played();
      if (now === null || offered()?.gameId !== now.gameId) return null;
      return choices()[now.scope] === undefined ? now : null;
    },
    (unsaved) => {
      if (unsaved !== null) save(unsaved.scope, unsaved.gameId);
    }
  );
  return () => {
    const decided = offered();
    return decided?.lesson === true &&
      decided.gameId === model.current()?.id &&
      lesson !== null
      ? () => {
          const game = model.current();
          if (game?.id === decided.gameId)
            lesson.open(game.turn === model.mySide() ? game.fen : undefined);
        }
      : undefined;
  };
}
