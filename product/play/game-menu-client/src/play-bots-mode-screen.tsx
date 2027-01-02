import { useLingui } from '@platform/lingui-solid-client/macro';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import type { GameSetupPreset } from '@platform/turn-game-shared/game-frame';
import { useMyId } from '@product/auth-client/use-current-user';
import { useBotSettingsMemory } from '@product/game-session-client/use-bot-settings-memory';
import {
  GameSessionsAttr,
  gameSessionTerminal,
} from '@product/game-session-shared/game-session-state';
import { SetupDecision } from '@product/game-ui-client/game-subject';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { savedSetupPresets } from '@product/profile-shared/setup-preference';
import { updateProfileDetailsMutation } from '@product/profile-shared/update-profile-details-mutation';
import {
  type QuickStart,
  QuickStartContext,
  useQuickStart,
} from '@product/quick-play-client/quick-start-context';
import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import { useSpaceCan } from '@product/spaces-client/use-space-can';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import type { SpaceModeRenderProps } from '@product/spaces-shared/space-mode';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show, untrack } from 'solid-js';
import { GAME_CAPABILITY } from './game-capabilities';
import { PlayBotsScreen, SHARED_GAME_SCREEN } from './shared-game-screens';

function usePresetAction() {
  const { t } = useLingui();
  return (preset: GameSetupPreset) => {
    const clock = preset.clock;
    if (!clock) return t`Start against bots`;
    const { minutes, increment } = clock;
    return t`Start against bots with ${minutes} min per side, ${increment} sec added per move`;
  };
}

function useLastPreset(game: () => string) {
  const actor = useMyId();
  const mutations = useMutationClient();
  const query = createQuery(
    () =>
      sql<{
        setup_presets: string | null;
      }>`SELECT setup_presets FROM profile_details WHERE owner_id = ${actor()} AND deleted_at IS NULL`
  );
  const last = createMemo(() =>
    query.isLoading()
      ? undefined
      : savedSetupPresets(query.rows()[0]?.setup_presets)[game()]
  );
  return {
    last,
    save: (preset: string) => {
      if (last() === preset) return;
      void mutations
        .mutate(updateProfileDetailsMutation, {
          setupPreset: { game: game(), preset },
        })
        .catch(() => undefined);
    },
  };
}

function useBotPresetTable() {
  const space = useSpaceRoomSessionId();
  const allowed = useSpaceCan(
    () => space() ?? '',
    PERMISSION.gameSessionCreate
  );
  const current = useSpaceRoomSelector(
    (state) => GameSessionsAttr.from(state).current
  );
  const free = () => {
    const game = current();
    return allowed() && (!game || gameSessionTerminal(game));
  };
  return { current, free };
}

function useBotPresetQuickStart(props: SpaceModeRenderProps) {
  const gameId = () => props.game.id;
  const facet = () => props.game.capabilities?.get(GAME_CAPABILITY.vsBot);
  const actor = useMyId();
  const memory = useBotSettingsMemory(actor, gameId);
  const preference = useLastPreset(gameId);
  const { current, free } = useBotPresetTable();
  const parentQuick = useQuickStart();
  const [requested, setRequested] = createSignal<string | null>(null);

  const startPreset = (preset: GameSetupPreset) => {
    const currentFacet = untrack(facet);
    if (!currentFacet?.presetChanges || !untrack(free)) return;
    memory.remember(currentFacet.presetChanges(preset));
    setRequested(preset.id);
  };

  const quickStart: QuickStart = {
    ...(parentQuick.easy === undefined ? {} : { easy: parentQuick.easy }),
    wants: (kind) =>
      (kind === 'computer' && requested() !== null) || parentQuick.wants(kind),
    settle: () => {
      const preset = untrack(requested);
      if (preset === null) {
        parentQuick.settle();
        return;
      }
      setRequested(null);
      const game = untrack(current);
      if (
        game?.mode === 'vs-bot' &&
        game.creator === untrack(actor) &&
        game.status === 'active'
      )
        preference.save(preset);
    },
  };

  return { facet, free, preference, requested, startPreset, quickStart };
}

export function PlayBotsModeScreen(props: SpaceModeRenderProps): JSX.Element {
  const state = useBotPresetQuickStart(props);
  const action = usePresetAction();

  const presetItems = createMemo(() => {
    if (!state.free()) return undefined;
    const list = state.facet()?.presets;
    if (list === undefined || list.length === 0) return undefined;
    return list.map((preset) => ({
      key: preset.id,
      label: preset.label(),
      action: action(preset),
      last: state.preference.last() === preset.id,
      start: () => state.startPreset(preset),
    }));
  });

  const openHistory = () =>
    props.navigation.showOwn(SHARED_GAME_SCREEN.historyHome);

  return (
    <QuickStartContext value={state.quickStart}>
      <PlayBotsScreen
        gameId={props.game.id}
        title={props.game.title}
        presets={
          <Show when={presetItems()}>
            {(items) => (
              <SetupDecision
                task="presets"
                presets={items()}
                opening={state.requested() !== null}
              />
            )}
          </Show>
        }
        onBack={props.navigation.backToModes}
        onBackFromBoard={props.navigation.backFromBoard}
        onHistory={
          props.game.capabilities?.has(GAME_CAPABILITY.history)
            ? openHistory
            : undefined
        }
      />
    </QuickStartContext>
  );
}
