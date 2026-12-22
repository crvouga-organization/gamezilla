import { useGamesRegistry } from '@libs/spaces-client-ts/games-registry-context';
import { useLessonOffer } from '@libs/spaces-client-ts/lesson-offer-context';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { deviceChoices } from '@pkgs/kv-root-client-ts/device-choices';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { useGamePresentation } from '@pkgs/turn-game-client-ts/turn-games-context';
import { type Accessor, createEffect, createMemo } from 'solid-js';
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
  const offered = createMemo<Offered | null>((before) => {
    const now = played();
    if (now === null) return before ?? null;
    if (before?.gameId === now.gameId) return before;
    if (lesson === null || !hydrated() || !lesson.ready()) return null;
    const first = choices()[now.scope];
    return {
      gameId: now.gameId,
      lesson:
        first === now.gameId || (first === undefined && !lesson.learned()),
    };
  });
  createEffect(
    () => ({ now: played(), offered: offered() }),
    ({ now, offered: decided }) => {
      if (now === null || decided?.gameId !== now.gameId) return;
      if (choices()[now.scope] === undefined) save(now.scope, now.gameId);
    }
  );
  return () => {
    const decided = offered();
    return decided?.lesson === true &&
      decided.gameId === model.current()?.id &&
      lesson !== null
      ? lesson.open
      : undefined;
  };
}
