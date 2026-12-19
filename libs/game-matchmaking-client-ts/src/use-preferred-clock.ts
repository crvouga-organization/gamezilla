import { multiplayerSideOf } from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import {
  DEFAULT_TIME_CONTROL,
  TIME_CONTROLS,
} from '@libs/game-matchmaking-shared-ts/time-control';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { useKvOptional } from '@pkgs/kv-root-client-ts/solid';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { type Accessor, createSignal } from 'solid-js';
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

function offered(id: string | undefined) {
  return TIME_CONTROLS.find((clock) => clock.id === id)?.id;
}

async function read(kv: Kv): Promise<Preferences> {
  const record = await kv.get(KEY);
  return record === null ? {} : (codec.decode(record) ?? {});
}

function createPreferences(kv?: Kv) {
  const [choices, setChoices] = createSignal<Preferences>({});
  const [hydrated, setHydrated] = createSignal(kv === undefined);
  if (kv) {
    void read(kv)
      .then((saved) => setChoices((current) => ({ ...saved, ...current })))
      .catch(() => undefined)
      .finally(() => setHydrated(true));
  }
  function save(scope: string, clock: string) {
    setChoices((current) => ({ ...current, [scope]: clock }));
    void kv
      ?.tx(async (tx) => {
        const saved = await read(tx);
        await tx.put(KEY, codec.encode({ ...saved, [scope]: clock }));
      })
      .catch(() => undefined);
  }
  return { choices, save, hydrated };
}

const devices = new WeakMap<Kv, ReturnType<typeof createPreferences>>();

function usePreferences() {
  const kv = useKvOptional();
  if (!kv) return createPreferences();
  const preferences = devices.get(kv) ?? createPreferences(kv);
  devices.set(kv, preferences);
  return preferences;
}

export function usePreferredClock(
  data: Pick<MultiplayerData, 'myId' | 'gameId' | 'current'>,
  timed: Accessor<boolean>
) {
  const { choices, save, hydrated } = usePreferences();
  const scope = () => JSON.stringify([data.myId(), data.gameId()]);
  const timeControl = () => {
    if (!timed() || !data.myId()) return DEFAULT_TIME_CONTROL;
    const preferred = offered(choices()[scope()]);
    if (preferred) return preferred;
    const match = data.current();
    if (match && multiplayerSideOf(match, data.myId()) !== null) {
      return (
        offered(match.time_control?.split('/').at(-1)) ?? DEFAULT_TIME_CONTROL
      );
    }
    return DEFAULT_TIME_CONTROL;
  };
  const choose = (next: string) => {
    if (timed() && data.myId() && offered(next)) save(scope(), next);
  };
  return { timeControl, choose, hydrated };
}
