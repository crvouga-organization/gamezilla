import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { ChipGroup } from '@pkgs/ui-root-client-ts/chip-group';
import { NumberStepper } from '@pkgs/ui-root-client-ts/number-stepper';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createSignal,
  createUniqueId,
  Match,
  Show,
  Switch,
} from 'solid-js';

export type GameOptionChoice = {
  value: string;
  label: JSX.Element;
  testId?: string | undefined;
};

export type GameOptionMessage = {
  text: JSX.Element;
  tone?: 'hint' | 'error' | undefined;
};

type GameOptionCommon = {
  label: string;
  /** Show the chosen value as text: the viewer cannot change it. */
  readOnly?: boolean | undefined;
  /**
   * Shipped as the control's `data-testid` (the stepper derives
   * `-decrease`, `-increase` and `-value` from it).
   */
  testId?: string | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

export type GameOptionChoiceField = GameOptionCommon & {
  kind: 'choice';
  options: readonly GameOptionChoice[];
  value: string;
  onChange: (value: string) => void;
};

export type GameOptionCountField = GameOptionCommon & {
  kind: 'count';
  value: number;
  min: number;
  max: number;
  step?: number | undefined;
  onChange: (value: number) => void;
  message?: GameOptionMessage | null | undefined;
};

export type GameOptionFieldProps = GameOptionChoiceField | GameOptionCountField;

function testIdSet(testId: string | undefined): ComponentDataSet | undefined {
  return testId === undefined ? undefined : { testid: testId };
}

function ReadOnlyOption(props: {
  label: string;
  value: JSX.Element;
}): JSX.Element {
  return (
    <div class="box flex-row items-center justify-between gap-3 py-1 min-h-11 min-w-0">
      <span class="text textLabel min-w-0">{props.label}</span>
      <span class="text textBody text-text-secondary min-w-0 truncate">
        {props.value}
      </span>
    </div>
  );
}

function ChoiceOption(props: { field: GameOptionChoiceField }): JSX.Element {
  const chosen = () =>
    props.field.options.find((option) => option.value === props.field.value)
      ?.label;
  return (
    <Show
      when={props.field.readOnly !== true}
      fallback={<ReadOnlyOption label={props.field.label} value={chosen()} />}
    >
      <ChipGroup
        label={props.field.label}
        options={props.field.options.map((option) => ({
          key: option.value,
          label: option.label,
          testid: option.testId,
        }))}
        selected={props.field.value}
        onSelect={(value) => props.field.onChange(value)}
        dataSet={testIdSet(props.field.testId)}
      />
    </Show>
  );
}

function CountOption(props: { field: GameOptionCountField }): JSX.Element {
  const messageId = `game-option-message-${createUniqueId()}`;
  return (
    <Show
      when={props.field.readOnly !== true}
      fallback={
        <ReadOnlyOption
          label={props.field.label}
          value={String(props.field.value)}
        />
      }
    >
      <div class="box gap-1 min-w-0">
        <NumberStepper
          label={props.field.label}
          value={props.field.value}
          min={props.field.min}
          max={props.field.max}
          step={props.field.step}
          onChange={(value) => props.field.onChange(value)}
          aria-describedby={props.field.message ? messageId : undefined}
          dataSet={testIdSet(props.field.testId)}
        />
        <Show when={props.field.message}>
          {(message) => (
            <p
              id={messageId}
              class={[
                'text textCaption',
                { 'text-destructive': message().tone === 'error' },
              ]}
              data-tone={message().tone ?? 'hint'}
            >
              {message().text}
            </p>
          )}
        </Show>
      </div>
    </Show>
  );
}

/**
 * `GameOptionField` -- one setting of a game while it is set up.
 *
 * - `kind: 'choice'`: one of a few named values, as a single-select
 *   `ChipGroup` (a radio group).
 * - `kind: 'count'`: a number in a range, as a `NumberStepper`, with an
 *   optional `message` under it (the range, or why a value is not allowed).
 *
 * `readOnly` is for someone who may see the settings but not change them:
 * the setting's name and its chosen value as text, no control. Every word is
 * the caller's.
 *
 * @example
 * ```tsx
 * <GameOptionField kind="choice" label="Board" value={size()} onChange={setSize}
 *   options={[{ value: '7', label: '7 × 7' }, { value: '9', label: '9 × 9' }]} />
 * <GameOptionField kind="count" label="Points to win" value={points()} min={1} max={99}
 *   onChange={setPoints} message={{ text: 'From 1 to 99' }} />
 * ```
 */
export function GameOptionField(props: GameOptionFieldProps): JSX.Element {
  return (
    <div
      class="box min-w-0"
      data-kind={props.kind}
      data-readonly={props.readOnly === true ? 'true' : undefined}
      {...dataAttrs({ component: 'GameOptionField', ...props.dataSet })}
    >
      <Switch>
        <Match when={props.kind === 'choice' ? props : undefined}>
          {(field) => <ChoiceOption field={field()} />}
        </Match>
        <Match when={props.kind === 'count' ? props : undefined}>
          {(field) => <CountOption field={field()} />}
        </Match>
      </Switch>
    </div>
  );
}

const MAX_SENDS_PER_DRAIN = 10_000;

function useOptionDraft<T>(
  read: Accessor<T>,
  apply: (value: T) => Promise<void>
): { value: Accessor<T>; change: (value: T) => void } {
  const [draft, setDraft] = createSignal<{ value: T } | null>(null);
  let latest: { value: T } | null = null;
  const show = (next: { value: T } | null): void => {
    latest = next;
    setDraft(next);
  };
  let sending = false;
  const send = async (): Promise<void> => {
    if (sending) return;
    sending = true;
    let sent: { value: T } | null = null;
    try {
      for (let attempt = 0; attempt < MAX_SENDS_PER_DRAIN; attempt++) {
        const next = latest;
        if (next === null || next === sent) break;
        sent = next;
        await apply(next.value);
      }
    } finally {
      sending = false;
      show(null);
    }
  };
  return {
    value: () => draft()?.value ?? read(),
    change: (value) => {
      if (value === (latest?.value ?? read())) return;
      show({ value });
      send().catch(() => show(null));
    },
  };
}

type GameRuleChoice = {
  kind: 'choice';
  value: string;
  options: readonly { value: string; label: () => string }[];
  save: ((value: string) => Promise<void>) | undefined;
};
type GameRuleCount = {
  kind: 'count';
  value: number;
  min: number;
  max: number;
  save: ((value: number) => Promise<void>) | undefined;
};
type Named = { id: string; label: string };
type Rule = Named & (GameRuleCount | GameRuleChoice);
type Seats = {
  kind: 'seats';
  players: { count: number; min: number; max: number };
};
function ruleId(id: string) {
  return `game-session-option-${id}`;
}
function SelectRule(props: { rule: Named & GameRuleChoice }) {
  const draft = useOptionDraft(
    () => props.rule.value,
    (value: string) => props.rule.save?.(value) ?? Promise.resolve()
  );
  const id = () => ruleId(props.rule.id);
  return (
    <GameOptionField
      kind="choice"
      label={props.rule.label}
      readOnly={!props.rule.save}
      testId={id()}
      value={draft.value()}
      onChange={draft.change}
      options={props.rule.options.map((choice) => ({
        value: choice.value,
        label: choice.label(),
        testId: `${id()}-${choice.value}`,
      }))}
    />
  );
}
function CountRule(props: { rule: Named & GameRuleCount }) {
  const draft = useOptionDraft(
    () => props.rule.value,
    (value: number) => props.rule.save?.(value) ?? Promise.resolve()
  );
  const id = () => ruleId(props.rule.id);
  const min = () => props.rule.min;
  const max = () => props.rule.max;
  return (
    <GameOptionField
      kind="count"
      label={props.rule.label}
      readOnly={!props.rule.save}
      testId={id()}
      value={draft.value()}
      min={min()}
      max={max()}
      onChange={draft.change}
      message={{
        text: (
          <Phrase purpose="citation" testId={`${id()}-range`}>
            <Trans>
              Choose from {min()} to {max()}.
            </Trans>
          </Phrase>
        ),
      }}
    />
  );
}
export function GameRule(props: Rule | Seats): JSX.Element {
  return (
    <Switch>
      <Match when={props.kind === 'seats' ? props : undefined}>
        {(seats) => (
          <GameOptionField
            kind="count"
            label={t`Players`}
            readOnly
            value={seats().players.count}
            min={seats().players.min}
            max={seats().players.max}
            onChange={() => undefined}
            dataSet={{ testid: 'game-session-players' }}
          />
        )}
      </Match>
      <Match when={props.kind === 'choice' ? props : undefined}>
        {(rule) => <SelectRule rule={rule()} />}
      </Match>
      <Match when={props.kind === 'count' ? props : undefined}>
        {(rule) => <CountRule rule={rule()} />}
      </Match>
    </Switch>
  );
}
