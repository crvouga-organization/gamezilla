import { useShownChoice } from '@platform/clock-client/shown-choice';
import { createSteadyEffect } from '@platform/clock-client/steady';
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
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { savedSetupPresets } from '@product/profile-shared/setup-preference';
import { updateProfileDetailsMutation } from '@product/profile-shared/update-profile-details-mutation';
import type { QuickStart } from '@product/quick-play-client/quick-start-context';
import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import { useSpaceCan } from '@product/spaces-client/use-space-can';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { defineScreenPlaces } from '@product/turn-game-client/screen-places';
import {
  type Accessor,
  createMemo,
  createSignal,
  isPending,
  latest,
  untrack,
} from 'solid-js';
import type { GameClient } from './game-client';
import { presetChanges } from './game-frame-contract';
import { SHARED_GAME_SCREEN } from './shared-game-screens';

export type GameMenuStage = 'open';

export type GameMenuPlace =
  | { readonly screen: 'home' }
  | { readonly screen: 'study' }
  | { readonly screen: 'how-to-play' }
  | { readonly screen: 'lesson'; readonly id: string };

const MENU: GameMenuPlace = { screen: 'home' };

export function availableMenuPlace(
  place: GameMenuPlace,
  offers: { readonly study: boolean; readonly lessons: boolean }
): GameMenuPlace {
  if (place.screen === 'home') return place;
  const available = place.screen === 'study' ? offers.study : offers.lessons;
  return available ? place : MENU;
}

function isGameMenuPlace(value: unknown): value is GameMenuPlace {
  if (typeof value !== 'object' || value === null || !('screen' in value))
    return false;
  if (value.screen === 'lesson')
    return 'id' in value && typeof value.id === 'string';
  return (
    value.screen === 'study' ||
    value.screen === 'home' ||
    value.screen === 'how-to-play'
  );
}

export const GAME_MENU_PLACES = defineScreenPlaces<
  GameMenuStage,
  GameMenuPlace
>({
  home: { open: MENU },
  screens: { open: ['home', 'how-to-play', 'lesson', 'study'] },
  parent: (place) =>
    place.screen === 'lesson'
      ? { screen: 'how-to-play' }
      : place.screen === 'study' || place.screen === 'how-to-play'
        ? MENU
        : null,
  isPlace: isGameMenuPlace,
});

export function useOpeningChoice(screen: Accessor<string>): {
  readonly opening: () => string | undefined;
  readonly openAfterShowing: (choice: string, open: () => void) => void;
} {
  const { opening, openAfterShowing } = useShownChoice();
  const arriving = (): string | undefined =>
    isPending(screen) ? latest(screen) : undefined;
  return { opening: () => opening() ?? arriving(), openAfterShowing };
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

type PresetOptions = {
  game: () => GameClient;
  screen: () => string;
  open: (start: () => void) => void;
  linked: QuickStart;
  action: (preset: GameSetupPreset) => string;
};

function usePresetTable() {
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

function usePresetLaunch(args: PresetOptions) {
  const gameId = () => args.game().shared.id;
  const actor = useMyId();
  const memory = useBotSettingsMemory(actor, gameId);
  const preference = useLastPreset(gameId);
  const { current, free } = usePresetTable();
  const [requested, request] = createSignal<string | null>(null);
  const bots = () => args.screen() === SHARED_GAME_SCREEN.vsBot;
  createSteadyEffect(bots, (shown) => {
    if (!shown) request(null);
  });
  const start = (preset: GameSetupPreset) => {
    const { presentation, shared } = args.game();
    const registration = shared.registration;
    if (
      !presentation ||
      !registration ||
      !free() ||
      !registration.capabilities['vs-bot']
    )
      return;
    memory.remember(presetChanges(registration, presentation.frame, preset));
    request(preset.id);
  };
  const quick: QuickStart = {
    wants: (kind) =>
      (kind === 'computer' && bots() && requested() !== null) ||
      args.linked.wants(kind),
    settle: () => {
      const preset = untrack(requested);
      if (!preset) {
        args.linked.settle();
        return;
      }
      request(null);
      const game = untrack(current);
      if (
        game?.mode === 'vs-bot' &&
        game.creator === untrack(actor) &&
        game.status === 'active'
      )
        preference.save(preset);
    },
  };
  return { quick, preference, start, free };
}

export function useSetupPresets(args: PresetOptions) {
  const { quick, preference, start, free } = usePresetLaunch(args);
  const choices = createMemo(() =>
    free()
      ? args.game().presentation?.frame.presets?.map((preset) => ({
          key: preset.id,
          label: preset.label(),
          action: args.action(preset),
          last: preference.last() === preset.id,
          start: () => args.open(() => start(preset)),
        }))
      : undefined
  );
  return { quick, choices };
}
