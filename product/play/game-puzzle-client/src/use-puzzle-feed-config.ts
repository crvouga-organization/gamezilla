import { createSteadyEffect } from '@platform/clock-client/steady';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useMyId } from '@product/auth-client/use-current-user';
import type { PuzzleFeedConfig } from '@product/game-puzzle-shared/puzzle-feed-config';
import {
  DEFAULT_PUZZLE_FEED_CONFIG,
  decodePuzzleFeedConfig,
  encodePuzzleFeedConfig,
} from '@product/game-puzzle-shared/puzzle-feed-config';
import { puzzleOwnerKey } from '@product/game-puzzle-shared/puzzle-namespace';
import { savePuzzleFeedSettingsMutation } from '@product/game-puzzle-shared/save-puzzle-feed-settings-mutation';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import type { PuzzleFeedConfigSetter } from './puzzle-feed-context';
import { usePuzzleFeedState } from './puzzle-feed-context';
import { usePuzzleGame } from './puzzle-feed-game-context';

type FeedSettingsRow = { readonly config: string };

function useSavedFeedConfig(
  key: Accessor<string>,
  paintReady: Accessor<boolean>
): {
  readonly saved: Accessor<PuzzleFeedConfig | null>;
  readonly loading: Accessor<boolean>;
} {
  const { rows, isLoading } = createQuery(() =>
    paintReady() && key().length > 0
      ? sql<FeedSettingsRow>`
          SELECT config
          FROM chess_puzzle_feed_settings
          WHERE id = ${key()}
            AND deleted_at IS NULL
        `
      : sql<FeedSettingsRow>`SELECT '' AS config WHERE false`
  );
  const saved = createMemo(() => {
    const text = rows()[0]?.config;
    return text === undefined ? null : (decodePuzzleFeedConfig(text) ?? null);
  });
  return { saved, loading: isLoading };
}

export function createPuzzleFeedConfigState(): [
  Accessor<PuzzleFeedConfig>,
  PuzzleFeedConfigSetter,
  Accessor<boolean>,
] {
  const myId = useMyId();
  const { paintReady } = useSyncEngine();
  const mutationClient = useMutationClient();
  const customize = useDecision(PERMISSION.puzzlesCustomizeFeed);
  const { namespace } = usePuzzleGame();
  const { saved, loading } = useSavedFeedConfig(
    () => (myId().length > 0 ? puzzleOwnerKey(namespace, myId()) : ''),
    paintReady
  );
  const [pending, setPending] = createSignal<PuzzleFeedConfig | null>(null);

  const config = createMemo(
    () => pending() ?? saved() ?? DEFAULT_PUZZLE_FEED_CONFIG
  );

  createSteadyEffect(
    () => {
      const edit = pending();
      const row = saved();
      if (edit === null || row === null || !customize().allowed) return false;
      return encodePuzzleFeedConfig(edit) === encodePuzzleFeedConfig(row);
    },
    (caughtUp) => {
      if (caughtUp) setPending(null);
    }
  );

  const setConfig: PuzzleFeedConfigSetter = (next) => {
    const value = typeof next === 'function' ? next(config()) : next;
    setPending(value);
    if (!customize().allowed) return;
    const drop = (): void => {
      if (pending() === value) setPending(null);
    };
    void mutationClient
      .mutate(savePuzzleFeedSettingsMutation, {
        config: encodePuzzleFeedConfig(value),
        ...(namespace === '' ? {} : { namespace }),
      })
      .then((result) => {
        if (!result.ok) drop();
      }, drop);
  };

  const configReady = createMemo(
    () => paintReady() && (!customize().allowed || !loading())
  );
  return [config, setConfig, configReady];
}

export function usePuzzleFeedConfig(): [
  Accessor<PuzzleFeedConfig>,
  PuzzleFeedConfigSetter,
] {
  const state = usePuzzleFeedState();
  return [state.config, state.setConfig];
}
