import { t } from '@lingui/core/macro';
import type { GameOptionGroup } from '@platform/turn-game-shared/game-frame';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Details,
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { GameRule } from '@product/game-ui-client/game-command';
import { AfterOpening } from '@product/space-ui-client/visit';
import type { JSX } from '@solidjs/web';
import {
  createMemo,
  createSignal,
  For,
  Match,
  onCleanup,
  Show,
  Switch,
} from 'solid-js';

type Option = GameOptionGroup<JSX.Element>;
export type GameFrameOptionsProps = {
  readonly options: readonly Option[];
  readonly position: string;
  readonly editable: boolean;
  /** Applies a configuration choice; rejects when it is refused. */
  readonly apply: (choice: string) => Promise<void>;
};

function RuleFields(props: GameFrameOptionsProps): JSX.Element {
  return (
    <For each={props.options}>
      {(option) => (
        <AfterOpening>
          <Switch>
            <Match when={option.kind === 'choice' ? option : undefined}>
              {(choice) => (
                <GameRule
                  kind="choice"
                  id={choice().id}
                  label={choice().label()}
                  value={choice().read(props.position)}
                  gamePosition={props.position}
                  options={choice().options.map((item) => ({
                    ...item,
                    label: () => item.label(props.position),
                  }))}
                  summary={choice().summary}
                  save={
                    props.editable
                      ? (value) => props.apply(choice().encode(value))
                      : undefined
                  }
                />
              )}
            </Match>
            <Match when={option.kind === 'count' ? option : undefined}>
              {(count) => (
                <GameRule
                  kind="count"
                  id={count().id}
                  label={count().label()}
                  value={count().read(props.position)}
                  min={count().min}
                  max={count().max}
                  save={
                    props.editable
                      ? (value) => props.apply(count().encode(value))
                      : undefined
                  }
                />
              )}
            </Match>
          </Switch>
        </AfterOpening>
      )}
    </For>
  );
}

export function ruleChange(option: Option, position: string) {
  const custom = option.custom;
  if (custom?.visible?.(position) === false) return undefined;
  return custom?.change(position);
}

function restoreChoice(option: Option, position: string): string {
  if (option.kind === 'choice') return option.encode(option.default);
  return option.restorePreset?.(position) ?? option.encode(option.default);
}

function usePresetRestore(props: GameFrameOptionsProps) {
  const [pending, setPending] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  let left = false;
  onCleanup(() => {
    left = true;
  });
  const restore = async () => {
    if (pending() || !props.editable) return;
    setPending(true);
    setFailed(false);
    try {
      const at = props.position;
      const changes = props.options.filter((option) =>
        option.custom?.change(at)
      );
      for (const option of changes) {
        if (left || !props.editable) return;
        if (option.read(at) === option.read(props.position))
          await props.apply(restoreChoice(option, props.position));
      }
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  };
  return { pending, failed, restore };
}

function RestorePreset(props: {
  readonly table: GameFrameOptionsProps;
  readonly changed: boolean;
}) {
  const preset = usePresetRestore(props.table);
  return (
    <Show when={props.table.editable && (props.changed || preset.pending())}>
      <Section purpose="quickActions">
        <Action
          scope="item"
          purpose="alternative"
          task="restart"
          label={t`Restore preset`}
          dataSet={{ testid: 'game-session-restore-preset' }}
          pending={preset.pending()}
          run={() => void preset.restore()}
        />
      </Section>
      <Show when={preset.failed()}>
        <Narrative purpose="instruction" update="event">
          {t`Couldn’t restore all the rules. Check the remaining changes and try again.`}
        </Narrative>
      </Show>
    </Show>
  );
}

function CustomRules(props: GameFrameOptionsProps) {
  const sections = createMemo(() => [
    ...new Set(
      props.options.flatMap(({ custom }) => (custom ? [custom.section] : []))
    ),
  ]);
  const changes = createMemo(() =>
    props.options
      .map((option) => ruleChange(option, props.position))
      .filter(Boolean)
      .join(' · ')
  );
  return (
    <>
      <Show when={changes()}>
        <Narrative
          purpose="metadata"
          update="event"
          testId="game-session-rule-changes"
        >
          {changes()}
        </Narrative>
      </Show>
      <Details
        purpose="alternatives"
        title={props.editable ? t`Customize rules` : t`View rules`}
        toggleTestId="game-session-custom-rules"
        summary={sections()
          .map((section) => section())
          .join(' · ')}
      >
        <For each={sections()}>
          {(section) => (
            <Section purpose="form">
              <Heading purpose="subgroup">{section()}</Heading>
              <RuleFields
                position={props.position}
                editable={props.editable}
                apply={props.apply}
                options={props.options.filter(
                  ({ custom }) =>
                    custom?.section === section &&
                    custom.visible?.(props.position) !== false
                )}
              />
            </Section>
          )}
        </For>
      </Details>
      <RestorePreset table={props} changed={changes().length > 0} />
    </>
  );
}

export function GameFrameOptions(props: GameFrameOptionsProps): JSX.Element {
  const custom = createMemo(() =>
    props.options.filter((option) => option.custom)
  );
  return (
    <>
      <RuleFields
        position={props.position}
        editable={props.editable}
        apply={props.apply}
        options={props.options.filter((option) => !option.custom)}
      />
      <Show when={custom().length > 0}>
        <AfterOpening>
          <CustomRules
            options={custom()}
            position={props.position}
            editable={props.editable}
            apply={props.apply}
          />
        </AfterOpening>
      </Show>
    </>
  );
}
