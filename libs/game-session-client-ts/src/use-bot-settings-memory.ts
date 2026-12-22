import {
  type GameSessionInput,
  gameSessionChoiceSchema,
} from '@libs/game-session-shared-ts/game-session-choice';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { deviceChoices } from '@pkgs/kv-root-client-ts/device-choices';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import type { Accessor } from 'solid-js';

const KEY = asKeyword('game-session.play-bots/last-settings');
const MOST_CHANGES = 48;

type Settings = readonly GameSessionInput[];
type Remembered = Record<string, Settings>;

function isSetting(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    gameSessionChoiceSchema.safeParse({ ...value, gameId: null, revision: 0 })
      .success
  );
}

function isRemembered(value: unknown): value is Remembered {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every(
      (settings) =>
        Array.isArray(settings) &&
        settings.length <= MOST_CHANGES &&
        settings.every(isSetting)
    )
  );
}

export const BOT_SETTINGS_CODEC = jsonKvCodec<Remembered>(KEY, isRemembered);

const useSaved = deviceChoices(KEY, BOT_SETTINGS_CODEC);

export type BotSettingsMemory = {
  readonly ready: Accessor<boolean>;
  readonly last: Accessor<Settings | undefined>;
  readonly remember: (settings: Settings) => void;
};

export function useBotSettingsMemory(
  myId: Accessor<string>,
  gameId: Accessor<string>
): BotSettingsMemory {
  const { choices, save, hydrated } = useSaved();
  const scope = (): string => JSON.stringify([myId(), gameId()]);
  return {
    ready: hydrated,
    last: () => choices()[scope()],
    remember: (settings) => {
      if (settings.length <= MOST_CHANGES) save(scope(), settings);
    },
  };
}
