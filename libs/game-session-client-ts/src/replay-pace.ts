import type {
  ReplayPace,
  ReplaySpeed,
} from '@pkgs/game-ui-client-ts/game-subject';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { useKvOptional } from '@pkgs/kv-root-client-ts/solid';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { type Accessor, createSignal } from 'solid-js';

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

async function read(kv: Kv): Promise<Speeds> {
  const value = await kv.get(key);
  return value === null ? {} : (codec.decode(value) ?? {});
}

function preferences(kv?: Kv) {
  const [choices, update] = createSignal<Speeds>({});
  if (kv) {
    void read(kv)
      .then((saved) => update((latest) => ({ ...saved, ...latest })))
      .catch(() => undefined);
  }
  function change(scope: string, speed: ReplaySpeed) {
    update((latest) => ({ ...latest, [scope]: speed }));
    void kv
      ?.tx(async (tx) => {
        const saved = await read(tx);
        await tx.put(key, codec.encode({ ...saved, [scope]: speed }));
      })
      .catch(() => undefined);
  }
  return { choices, change };
}

const devices = new WeakMap<Kv, ReturnType<typeof preferences>>();

export function useReplayPace(
  owner: Accessor<string>,
  game: Accessor<string>
): ReplayPace {
  const kv = useKvOptional();
  const prefs = kv ? (devices.get(kv) ?? preferences(kv)) : preferences();
  if (kv) devices.set(kv, prefs);
  const scope = () => JSON.stringify([owner(), game()]);
  return {
    speed: () => prefs.choices()[scope()] ?? 1,
    change: (value) => prefs.change(scope(), value),
  };
}
