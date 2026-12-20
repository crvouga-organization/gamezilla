import type {
  ReplayPace,
  ReplaySpeed,
} from '@pkgs/game-ui-client-ts/game-subject';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { deviceChoices } from '@pkgs/kv-root-client-ts/device-choices';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import type { Accessor } from 'solid-js';

const key = asKeyword('game.archive/replay-speed');
type Speeds = Record<string, ReplaySpeed>;
const codec = jsonKvCodec<Speeds>(
  asKeyword('game.archive/choices'),
  (value): value is Speeds =>
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.values(value).every((v) => v === 0.5 || v === 1 || v === 2)
);

const usePreferences = deviceChoices(key, codec);

export function useReplayPace(
  owner: Accessor<string>,
  game: Accessor<string>
): ReplayPace {
  const prefs = usePreferences();
  const scope = () => JSON.stringify([owner(), game()]);
  return {
    speed: () => prefs.choices()[scope()] ?? 1,
    change: (value) => prefs.save(scope(), value),
  };
}
