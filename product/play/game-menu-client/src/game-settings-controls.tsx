import { useTimers } from '@platform/clock-client/solid';
import {
  type MasterSettings,
  MasterSoundSettings,
} from '@platform/sounds-client/master-settings';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import {
  Entry,
  PreferenceToggle,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  type ControlLevel,
  type GameControl,
  saveGameControl,
} from '@product/game-session-app-module-shared/game-controls';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  For,
  onCleanup,
  type ParentProps,
  Show,
  untrack,
} from 'solid-js';
import {
  type ChoicePreference,
  GameControls,
  type GamePreference,
  type TogglePreference,
  usePreferenceState,
} from './game-preferences';
import { type GameSettingsPlace, gameSettingsHandle } from './game-settings';

type PreferenceState = ReturnType<typeof usePreferenceState>;

export type GamePreferenceStates = ReadonlyMap<GamePreference, PreferenceState>;

type RowProps<Preference extends GamePreference> = {
  readonly preference: Preference;
  readonly states: GamePreferenceStates | undefined;
  readonly testId: string;
};

function rowState(props: RowProps<GamePreference>): PreferenceState {
  return untrack(
    () =>
      props.states?.get(props.preference) ??
      usePreferenceState(props.preference)
  );
}

function ToggleRow(props: RowProps<TogglePreference>): JSX.Element {
  const [value, setValue] = rowState(props);
  return (
    <PreferenceToggle
      title={props.preference.title()}
      description={props.preference.caption?.()}
      value={value() === true}
      change={setValue}
      switchDataSet={{ testid: `${props.testId}-switch` }}
      dataSet={{ testid: props.testId }}
    />
  );
}

function ChoiceRow(props: RowProps<ChoicePreference<string>>): JSX.Element {
  const [value, setValue] = rowState(props);
  const segments = createMemo(() =>
    props.preference.options.map((option) => ({
      key: option.key,
      label: option.label(),
    }))
  );
  return (
    <Entry
      behavior="read"
      title={props.preference.title()}
      description={
        <Section purpose="preference">
          <Show when={props.preference.caption}>
            {(caption) => (
              <Narrative purpose="annotation">{caption()()}</Narrative>
            )}
          </Show>
          <Choice
            purpose="preference"
            labelledByHeading
            accessibleName={props.preference.title()}
            options={segments()}
            value={String(value())}
            change={setValue}
            dataSet={{ testid: `${props.testId}-control` }}
          />
        </Section>
      }
      dataSet={{ testid: props.testId }}
    />
  );
}

function toggleOf(preference: GamePreference): TogglePreference | undefined {
  return preference.kind === 'toggle' ? preference : undefined;
}

function choiceOf(
  preference: GamePreference
): ChoicePreference<string> | undefined {
  return preference.kind === 'choice' ? preference : undefined;
}

export function GamePreferenceRows(props: {
  readonly gameId: string;
  readonly place: GameSettingsPlace;
  readonly preferences: readonly GamePreference[];
  readonly states?: GamePreferenceStates | undefined;
}): JSX.Element {
  return (
    <For each={props.preferences}>
      {(preference) => (
        <>
          <Show when={toggleOf(preference)} keyed>
            {(toggle) => (
              <ToggleRow
                preference={toggle}
                states={props.states}
                testId={gameSettingsHandle(
                  props.gameId,
                  props.place,
                  toggle.name
                )}
              />
            )}
          </Show>
          <Show when={choiceOf(preference)} keyed>
            {(choice) => (
              <ChoiceRow
                preference={choice}
                states={props.states}
                testId={gameSettingsHandle(
                  props.gameId,
                  props.place,
                  choice.name
                )}
              />
            )}
          </Show>
        </>
      )}
    </For>
  );
}

export function useGamePreferencesReset(
  preferences: readonly GamePreference[]
): {
  readonly states: GamePreferenceStates;
  readonly changed: Accessor<boolean>;
  readonly reset: () => void;
} {
  const states: GamePreferenceStates = new Map(
    preferences.map((preference) => {
      const state = usePreferenceState(preference);
      return [preference, state];
    })
  );
  const changed = createMemo(() =>
    [...states].some(([preference, [value]]) => value() !== preference.default)
  );
  return {
    states,
    changed,
    reset: () => {
      for (const [preference, [, setValue]] of states)
        setValue(preference.default);
    },
  };
}

const VOLUME_STEPS = 100;
const SLIDER_IDLE_MS = 250;

function useControlLevels() {
  const owner = useMyId();
  const mutations = useMutationClient();
  const query = createQuery(
    () => sql<ControlLevel>`
    SELECT control, level FROM game_controls WHERE owner_id = ${owner()} AND deleted_at IS NULL
  `
  );
  const levels = createMemo(
    () =>
      new Map(
        (query.isLoading() ? [] : query.rows()).map((row) => [
          row.control,
          row.level,
        ])
      )
  );
  return {
    read: (control: GameControl) => levels().get(control),
    save: (control: GameControl, level: number) => {
      void mutations.mutate(saveGameControl, { control, level });
    },
  };
}

function useSyncedSound(
  controls: ReturnType<typeof useControlLevels>,
  sound: MasterSettings
): MasterSettings {
  const timers = useTimers();
  let timer: unknown;
  onCleanup(() => {
    if (timer !== undefined) timers.clearTimeout(timer);
  });
  createEffect(
    () => controls.read('muted'),
    (level) => {
      if (level !== undefined) sound.setMuted(level > 0);
    }
  );
  createEffect(
    () => controls.read('volume'),
    (level) => {
      if (level !== undefined && timer === undefined)
        sound.setMasterVolume(level / VOLUME_STEPS);
    }
  );
  return {
    muted: sound.muted,
    masterVolume: sound.masterVolume,
    setMuted(next) {
      const muted = typeof next === 'function' ? next(sound.muted()) : next;
      sound.setMuted(muted);
      controls.save('muted', Number(muted));
    },
    setMasterVolume(next) {
      const volume =
        typeof next === 'function' ? next(sound.masterVolume()) : next;
      sound.setMasterVolume(volume);
      if (timer !== undefined) timers.clearTimeout(timer);
      const level = Math.round(volume * VOLUME_STEPS);
      timer = timers.setTimeout(() => {
        timer = undefined;
        controls.save('volume', level);
      }, SLIDER_IDLE_MS);
    },
  };
}

function boundToggle(
  controls: ReturnType<typeof useControlLevels>,
  key: string
) {
  if (
    key !== 'chess-premoves' &&
    key !== 'chess-legal-moves' &&
    key !== 'chess-last-move'
  )
    return;
  return {
    read: (fallback: Accessor<boolean>) => {
      const level = controls.read(key);
      return level === undefined ? fallback() : level > 0;
    },
    save: (enabled: boolean) => controls.save(key, Number(enabled)),
  };
}

export function SyncedGameControls(props: ParentProps): JSX.Element {
  const controls = useControlLevels();
  return (
    <GameControls.Provider value={(key) => boundToggle(controls, key)}>
      <MasterSoundSettings bind={(device) => useSyncedSound(controls, device)}>
        {props.children}
      </MasterSoundSettings>
    </GameControls.Provider>
  );
}
