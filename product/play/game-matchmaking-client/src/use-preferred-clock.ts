import { multiplayerSideOf } from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import {
  ADJUSTABLE_CLOCKS,
  DEFAULT_TIME_CONTROL,
  TIME_CONTROLS,
} from '@libs/game-matchmaking-shared-ts/time-control';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { deviceChoices } from '@pkgs/kv-root-client-ts/device-choices';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import type { Accessor } from 'solid-js';
import type { MultiplayerData } from './use-multiplayer-data';

const KEY = asKeyword('chess.multiplayer/chosen-time-control');
type Preferences = Record<string, string>;
const codec = jsonKvCodec<Preferences>(
  KEY,
  (value): value is Preferences =>
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((entry) => typeof entry === 'string')
);

type ClockOptions = {
  readonly namespace: string;
  readonly customIncrement?: boolean;
  readonly presets?: readonly { readonly id: string }[];
};

function offered(id: string | undefined, options: ClockOptions | undefined) {
  if (!id) return undefined;
  if (options?.presets?.some((preset) => preset.id === id)) return id;
  const clocks = options?.customIncrement ? ADJUSTABLE_CLOCKS : TIME_CONTROLS;
  return clocks.find((clock) => clock.id === id)?.id;
}

const usePreferences = deviceChoices(KEY, codec);

export function usePreferredClock(
  data: Pick<MultiplayerData, 'myId' | 'gameId' | 'current'>,
  timed: Accessor<boolean>,
  clocks?: Accessor<ClockOptions | undefined>
) {
  const { choices, save, hydrated } = usePreferences();
  const scope = () => JSON.stringify([data.myId(), data.gameId()]);
  const timeControl = () => {
    if (!timed() || !data.myId()) return DEFAULT_TIME_CONTROL;
    const options = clocks?.();
    const preferred = offered(choices()[scope()], options);
    if (preferred) return preferred;
    const match = data.current();
    if (match && multiplayerSideOf(match, data.myId()) !== null) {
      const control = match.time_control;
      const id =
        options && control?.startsWith(options.namespace)
          ? control.slice(options.namespace.length)
          : control?.split('/').at(-1);
      return offered(id, options) ?? DEFAULT_TIME_CONTROL;
    }
    return DEFAULT_TIME_CONTROL;
  };
  const choose = (next: string) => {
    if (timed() && data.myId() && offered(next, clocks?.()))
      save(scope(), next);
  };
  return { timeControl, choose, hydrated };
}
