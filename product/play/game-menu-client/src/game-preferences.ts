import { asKeyword, type Keyword } from '@platform/keyword-shared/keyword';
import { createKvState } from '@platform/kv-client/solid';
import {
  booleanKvCodec,
  enumKvCodec,
} from '@platform/kv-shared/kv-state-codec';
import { useBoardChoice } from '@product/profile-client/use-board-choice';
import type { JSX } from '@solidjs/web';
import type { Accessor } from 'solid-js';

const KEBAB = /^[a-z][a-z0-9]+(?:-[a-z0-9]+)*$/;
export const VALUE_ATTR = asKeyword('ui.prefs/value');
const MAX_NAME_LENGTH = 64;
const MIN_CHOICES = 2;
const MAX_CHOICES = 4;

type PreferenceCopy = {
  readonly title: () => string;
  readonly caption?: (() => string) | undefined;
};

type ChoiceOption<Key extends string> = {
  readonly key: Key;
  readonly label: () => string;
};

type Declared = {
  readonly gameId: string;
  readonly name: string;
  readonly storageKey: Keyword;
};

export type TogglePreference = Declared &
  PreferenceCopy & {
    readonly kind: 'toggle';
    readonly synced?: boolean | undefined;
    readonly default: boolean;
    readonly use: () => Accessor<boolean>;
  };

type BoardChoice = {
  readonly boardAppearance?: 'theme' | 'pieces' | 'confirmation' | undefined;
  readonly preview?:
    | ((read: (name: string) => string) => JSX.Element)
    | undefined;
};

export type ChoicePreference<Key extends string> = Declared &
  BoardChoice &
  PreferenceCopy & {
    readonly kind: 'choice';
    readonly default: Key;
    readonly options: readonly ChoiceOption<Key>[];
    readonly use: () => Accessor<Key>;
  };

export type GamePreference = TogglePreference | ChoicePreference<string>;

export type GamePreferencesTarget = {
  readonly kind: 'preferences';
  readonly subtitle?: (() => JSX.Element) | undefined;
  readonly preferences: readonly GamePreference[];
};

export type GamePreferenceBinder = {
  readonly toggle: (
    name: string,
    spec: PreferenceCopy & {
      readonly default: boolean;
      readonly synced?: boolean | undefined;
    }
  ) => TogglePreference;
  readonly choice: <const Key extends string>(
    name: string,
    spec: PreferenceCopy &
      BoardChoice & {
        readonly default: NoInfer<Key>;
        readonly options: readonly ChoiceOption<Key>[];
      }
  ) => ChoicePreference<Key>;
};

function declared(gameId: string, name: string): Declared {
  const storageName = `game-${gameId}-${name}`;
  if (!KEBAB.test(gameId))
    throw new Error(`${gameId}: a game id is a lowercase kebab-case slug`);
  if (!KEBAB.test(name))
    throw new Error(
      `${gameId}: preference "${name}" needs a lowercase kebab-case name`
    );
  if (storageName.length > MAX_NAME_LENGTH)
    throw new Error(
      `${gameId}: preference "${name}" has a name too long to keep on a device: shorten it`
    );
  return { gameId, name, storageKey: asKeyword(`ui.prefs/${storageName}`) };
}

function assertChoices(
  where: string,
  fallback: string,
  keys: readonly string[]
): void {
  if (keys.length < MIN_CHOICES || keys.length > MAX_CHOICES)
    throw new Error(
      `${where} offers ${String(keys.length)} options: a choice offers ${String(MIN_CHOICES)} to ${String(MAX_CHOICES)} — use a toggle for two states of one thing`
    );
  if (new Set(keys).size !== keys.length)
    throw new Error(`${where} names two of its options the same`);
  if (!keys.includes(fallback))
    throw new Error(
      `${where} defaults to "${fallback}", which is not an option`
    );
  if (keys.some((key) => !KEBAB.test(key)))
    throw new Error(`${where} needs lowercase kebab-case option keys`);
}

function useToggle(base: Declared, fallback: boolean, synced?: boolean) {
  const [local, save] = createKvState<boolean>({
    key: base.storageKey,
    default: fallback,
    codec: booleanKvCodec(VALUE_ATTR),
  });
  if (!synced) return [local, save] as const;
  const [choice, change, failed] = useBoardChoice(
    `${base.gameId}:${base.name}`,
    ['on', 'off'] as const,
    () => (local() ? 'on' : 'off'),
    (next) => save(next === 'on')
  );
  return [
    () => choice() === 'on',
    (next: boolean) => change(next ? 'on' : 'off'),
    failed,
  ] as const;
}

function useChoice<Key extends string>(
  base: Declared & BoardChoice,
  keys: readonly Key[],
  fallback: Key
) {
  const [local, save] = createKvState<Key>({
    key: base.storageKey,
    default: fallback,
    codec: enumKvCodec(VALUE_ATTR, keys),
  });
  if (!base.boardAppearance) return [local, save] as const;
  return useBoardChoice(
    `${base.gameId}:${base.boardAppearance}`,
    keys,
    local,
    save
  );
}

export function gamePreferences(gameId: string): GamePreferenceBinder {
  return {
    toggle: (name, spec) => {
      const base = declared(gameId, name);
      return {
        ...base,
        title: spec.title,
        caption: spec.caption,
        default: spec.default,
        kind: 'toggle',
        synced: spec.synced,
        use: () => useToggle(base, spec.default, spec.synced)[0],
      };
    },
    choice: (name, spec) => {
      const base = declared(gameId, name);
      const keys = spec.options.map((option) => option.key);
      assertChoices(`${gameId}: preference "${name}"`, spec.default, keys);
      return {
        ...base,
        title: spec.title,
        caption: spec.caption,
        default: spec.default,
        options: spec.options,
        kind: 'choice',
        boardAppearance: spec.boardAppearance,
        preview: spec.preview,
        use: () =>
          useChoice(
            { ...base, boardAppearance: spec.boardAppearance },
            keys,
            spec.default
          )[0],
      };
    },
  };
}

export function preferencesGroup(
  preferences: readonly GamePreference[],
  subtitle?: () => JSX.Element
): GamePreferencesTarget {
  return { kind: 'preferences', subtitle, preferences };
}

export function usePreferenceState(
  preference: GamePreference
): readonly [
  Accessor<boolean | string>,
  (next: boolean | string) => void,
  (Accessor<boolean> | undefined)?,
] {
  if (preference.kind === 'toggle') {
    const [value, setValue, failed] = useToggle(
      preference,
      preference.default,
      preference.synced
    );
    return [value, (next) => setValue(next === true), failed];
  }
  const keys = preference.options.map((option) => option.key);
  const [value, setValue, failed] = useChoice(
    preference,
    keys,
    preference.default
  );
  return [
    value,
    (next) => {
      if (typeof next === 'string' && keys.includes(next)) setValue(next);
    },
    failed,
  ];
}
