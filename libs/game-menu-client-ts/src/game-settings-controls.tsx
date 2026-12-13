import { Entry } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Choice } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { Setting } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { createMemo, For, Show, untrack } from 'solid-js';
import {
  type ChoicePreference,
  type GamePreference,
  type TogglePreference,
  usePreferenceState,
} from './game-preferences';
import { type GameSettingsPlace, gameSettingsHandle } from './game-settings';

type RowProps<Preference extends GamePreference> = {
  readonly preference: Preference;
  readonly testId: string;
};

function ToggleRow(props: RowProps<TogglePreference>): JSX.Element {
  const [value, setValue] = untrack(() => usePreferenceState(props.preference));
  return (
    <Entry
      behavior="read"
      title={props.preference.title()}
      description={props.preference.caption?.()}
      control={
        <Setting
          value={value() === true}
          change={setValue}
          accessibleName={props.preference.title()}
          dataSet={{ testid: `${props.testId}-switch` }}
        />
      }
      dataSet={{ testid: props.testId }}
    />
  );
}

function ChoiceRow(props: RowProps<ChoicePreference<string>>): JSX.Element {
  const [value, setValue] = untrack(() => usePreferenceState(props.preference));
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
}): JSX.Element {
  return (
    <For each={props.preferences}>
      {(preference) => (
        <>
          <Show when={toggleOf(preference)} keyed>
            {(toggle) => (
              <ToggleRow
                preference={toggle}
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
