import { t } from '@lingui/core/macro';
import { FieldName } from '@platform/ui-client/field-label';
import { CheckIcon } from '@platform/ui-client/icons';
import { NumberStepper } from '@platform/ui-client/number-stepper';
import { useUiCue } from '@platform/ui-client/theme-context';
import {
  type ChoiceArtwork,
  SetupChoice,
} from '@platform/ui-semantic-client/semantic-selection';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Match,
  Show,
  Switch,
} from 'solid-js';

type GameOptionChoice = {
  preview?: (() => readonly JSX.Element[]) | undefined;
  art?: ChoiceArtwork | undefined;
  value: string;
  label: JSX.Element;
  testId?: string | undefined;
};

type GameOptionMessage = {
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

type GameOptionChoiceField = GameOptionCommon & {
  kind: 'choice';
  options: readonly GameOptionChoice[];
  value: string;
  onChange: (value: string) => void;
  message?: GameOptionMessage | null | undefined;
};

type GameOptionCountField = GameOptionCommon & {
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
      <FieldName>{props.label}</FieldName>
      <span class="text textBody text-text-secondary min-w-0 truncate">
        {props.value}
      </span>
    </div>
  );
}

function PreviewCard(props: {
  item: GameOptionChoice;
  selected: boolean;
  choose: () => void;
}) {
  const cue = useUiCue();
  const images = createMemo(() => props.item.preview?.() ?? []);
  const group = () => images().length > 1;
  return (
    <button
      type="button"
      class={[
        'clickable clickableTint box min-w-0 gap-2 rounded-lg border-2 p-1',
        props.selected ? 'border-tint bg-tint-subtle' : 'border-transparent',
        { 'col-span-full': group() },
      ]}
      aria-pressed={props.selected ? 'true' : 'false'}
      data-testid={props.item.testId}
      onClick={() => {
        cue('choose');
        props.choose();
      }}
    >
      <span class={['grid w-full gap-2', { 'grid-cols-3': group() }]}>
        <For each={images()}>
          {(image) => (
            <span class="block rounded-md overflow-hidden">{image}</span>
          )}
        </For>
      </span>
      <span class="text textBody controlLabel flex items-center justify-center gap-1">
        {props.item.label}
        <Show when={props.selected}>
          <CheckIcon size="sm" tone="tint" />
        </Show>
      </span>
    </button>
  );
}
function PreviewChoice(props: { field: GameOptionChoiceField }) {
  const current = () =>
    props.field.options.find((item) => item.value === props.field.value);
  return (
    <SetupChoice
      purpose="gallery"
      title={props.field.label}
      value={props.field.value}
      dataSet={testIdSet(props.field.testId) ?? {}}
      label={
        <span class="flex items-center gap-3">
          <span class="block w-16 shrink-0 overflow-hidden rounded-md">
            {current()?.preview?.()[0]}
          </span>
          {current()?.label}
        </span>
      }
    >
      {(close) => (
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <For each={props.field.options}>
            {(item) => (
              <PreviewCard
                item={item}
                selected={props.field.value === item.value}
                choose={() => {
                  close();
                  props.field.onChange(item.value);
                }}
              />
            )}
          </For>
        </div>
      )}
    </SetupChoice>
  );
}
function OptionMessage(props: {
  message: GameOptionMessage | null | undefined;
  testId: string | undefined;
  id?: string | undefined;
}): JSX.Element {
  return (
    <Show when={props.message}>
      {(message) => (
        <p
          id={props.id}
          class={[
            'text textCaption',
            { 'text-destructive': message().tone === 'error' },
          ]}
          data-tone={message().tone ?? 'hint'}
          data-testid={props.testId}
        >
          {message().text}
        </p>
      )}
    </Show>
  );
}

function ChoiceControl(props: { field: GameOptionChoiceField }): JSX.Element {
  const chosen = () =>
    props.field.options.find((option) => option.value === props.field.value)
      ?.label;
  return (
    <Show
      when={props.field.readOnly !== true}
      fallback={<ReadOnlyOption label={props.field.label} value={chosen()} />}
    >
      <Show
        when={
          !props.field.options.length ||
          !props.field.options.every((item) => item.preview)
        }
        fallback={<PreviewChoice field={props.field} />}
      >
        <SetupChoice
          label={props.field.label}
          options={props.field.options.map((option) => ({
            key: option.value,
            art: option.art,
            label: option.label,
            testid: option.testId,
          }))}
          value={props.field.value}
          change={(value) => props.field.onChange(value)}
          dataSet={testIdSet(props.field.testId)}
        />
      </Show>
    </Show>
  );
}

function ChoiceOption(props: { field: GameOptionChoiceField }): JSX.Element {
  return (
    <div class="box gap-1 min-w-0">
      <ChoiceControl field={props.field} />
      <OptionMessage
        message={props.field.message}
        testId={props.field.testId && `${props.field.testId}-summary`}
      />
    </div>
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
        <OptionMessage
          id={messageId}
          message={props.field.message}
          testId={props.field.testId && `${props.field.testId}-range`}
        />
      </div>
    </Show>
  );
}

/**
 * `GameOptionField` -- one setting of a game while it is set up.
 *
 * - `kind: 'choice'`: one of a few named values, in a responsive selector,
 *   with an optional `message` under it (what the chosen value changes).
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
      class="box min-w-0 py-1"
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
  gamePosition?: string;
  kind: 'choice';
  value: string;
  options: readonly {
    value: string;
    label: () => string;
    preview?: (position: string) => readonly JSX.Element[];
    art?: ChoiceArtwork;
  }[];
  summary?: ((value: string) => string) | undefined;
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
      message={
        props.rule.summary && { text: props.rule.summary(draft.value()) }
      }
      options={props.rule.options.map((choice) => ({
        value: choice.value,
        art: choice.art,
        preview: choice.preview
          ? () => choice.preview?.(props.rule.gamePosition ?? '') ?? []
          : undefined,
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
      message={{ text: t`From ${min()} to ${max()}` }}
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
