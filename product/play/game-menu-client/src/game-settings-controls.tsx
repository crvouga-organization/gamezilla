import { Trans } from '@platform/lingui-solid-client/macro';
import { Entry } from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  Choice,
  PreferenceToggle,
} from '@platform/ui-semantic-client/semantic-selection';

import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, For, Show, untrack } from 'solid-js';
import {
  type ChoicePreference,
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
  const [value, setValue, failed] = rowState(props);
  return (
    <PreferenceToggle
      title={props.preference.title()}
      description={
        failed?.() ? (
          <Trans>Could not save this choice. Try again.</Trans>
        ) : (
          props.preference.caption?.()
        )
      }
      value={value() === true}
      change={setValue}
      switchDataSet={{ testid: `${props.testId}-switch` }}
      dataSet={{ testid: props.testId }}
    />
  );
}

function ChoiceRow(props: RowProps<ChoicePreference<string>>): JSX.Element {
  const [value, setValue, failed] = rowState(props);
  const read = (name: string): string => {
    for (const [preference, state] of props.states ?? [])
      if (preference.name === name) return String(state[0]());
    return '';
  };
  const segments = createMemo(() =>
    props.preference.options.map((option) => ({
      key: option.key,
      label: option.label(),
      testid: `${props.testId}-control-${option.key}`,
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
          <Show when={props.preference.preview} keyed>
            {(preview) => preview(read)}
          </Show>
          <Show when={failed?.()}>
            <Narrative purpose="annotation">
              <Trans>Could not save this choice. Try again.</Trans>
            </Narrative>
          </Show>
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
