import type { LocalizedString } from '@pkgs/i18n-shared-ts/localized-string';
import { Checkbox } from '@pkgs/ui-root-client-ts/checkbox';
import { Chip } from '@pkgs/ui-root-client-ts/chip';
import { ChipGroup } from '@pkgs/ui-root-client-ts/chip-group';
import { CheckIcon } from '@pkgs/ui-root-client-ts/icons';
import { Pressable } from '@pkgs/ui-root-client-ts/pressable';
import { SegmentedControl } from '@pkgs/ui-root-client-ts/segmented-control';
import { Select } from '@pkgs/ui-root-client-ts/select';
import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';
import { P } from '@pkgs/ui-root-client-ts/text';
import type {
  SelectOption,
  SelectRenderOption,
  SelectValue,
} from '@pkgs/ui-root-shared-ts/select-types';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import {
  type ChoicePurpose,
  compareTogether,
  type Named,
  type SelectionPurpose,
  selectionPolicy,
  type Value,
} from './interaction-policy';
import type { Tracking } from './structure-policy';

type RecordDetails = {
  name: string;
  metadata: string;
  quantity?: string | undefined;
  warning?: string | undefined;
  membership: {
    label: string;
    included: boolean;
    change: (next: boolean) => void;
  };
};

function ManagedOption(props: {
  details: RecordDetails;
  selected: boolean;
  unavailable: boolean;
  pending: boolean;
  choose: () => void;
}): JSX.Element {
  const contents = () => (
    <StackVertical grow paddingY="md" gap="xs">
      <P tone={props.unavailable ? 'secondary' : 'default'} lines={1}>
        {props.details.name}
      </P>
      <StackHorizontal align="center" gap="xs" wrap>
        <P variant="caption">{props.details.metadata}</P>
        <Show when={props.details.quantity}>
          {(value) => (
            <P variant="caption" numeral>
              · {value()}
            </P>
          )}
        </Show>
        <Show when={props.details.warning}>
          {(value) => (
            <P variant="caption" tone="warning">
              · {value()}
            </P>
          )}
        </Show>
      </StackHorizontal>
    </StackVertical>
  );
  return (
    <StackHorizontal align="center" gap="md" paddingX="lg">
      <Checkbox
        aria-label={props.details.membership.label}
        checked={props.details.membership.included}
        onToggle={props.details.membership.change}
        disabled={props.pending}
      />
      <Show
        when={!props.unavailable}
        fallback={<StackHorizontal grow>{contents()}</StackHorizontal>}
      >
        <Pressable grow onPress={props.choose} selected={props.selected}>
          {contents()}
        </Pressable>
      </Show>
      <Show when={props.selected && !props.unavailable}>
        <CheckIcon size="sm" tone="tint" />
      </Show>
    </StackHorizontal>
  );
}

export function Membership(
  props: Named & Value<boolean> & { partial?: boolean | undefined }
): JSX.Element {
  return (
    <Checkbox
      checked={props.value}
      onToggle={props.change}
      label={props.label}
      aria-label={props.accessibleName}
      disabled={props.disabled}
      dataSet={props.dataSet}
      indeterminate={props.partial}
    />
  );
}

export type Alternative<K extends string> = {
  key: K;
  label: string;
  testid?: string | undefined;
};

type Alternatives<K extends string> = Named & {
  options: readonly Alternative<K>[];
};

/** One of a small set of named alternatives that can be compared directly. */
export function Choice<K extends string>(
  props: Alternatives<K> & Value<K> & { purpose: ChoicePurpose }
): JSX.Element {
  const together = () =>
    props.accessibleName !== undefined &&
    compareTogether(props.purpose, props.options.length);
  return (
    <Show
      when={together()}
      fallback={
        <ChipGroup
          options={props.options}
          selected={props.value}
          onSelect={props.change}
          disabled={props.disabled}
          label={props.label}
          aria-label={props.accessibleName}
          dataSet={props.dataSet}
        />
      }
    >
      <SegmentedControl
        segments={props.options}
        selected={props.value}
        onSelect={props.change}
        disabled={props.disabled}
        aria-label={props.accessibleName}
        dataSet={props.dataSet}
      />
    </Show>
  );
}

type ChoiceOptionProps = {
  readonly label: JSX.Element;
  readonly name?: string | undefined;
  readonly selected: boolean;
  readonly run: () => void;
  readonly disabled?: boolean | undefined;
  readonly dataSet?: Tracking | undefined;
};

/** One toggleable alternative within a choice that spans multiple groups. */
export function ChoiceOption(props: ChoiceOptionProps): JSX.Element {
  return (
    <Chip
      label={props.label}
      aria-label={props.name}
      selected={props.selected}
      onClick={props.run}
      disabled={props.disabled}
      dataSet={props.dataSet}
    />
  );
}

/** Select any subset, retaining the declared order when changing membership. */
export function Subset<K extends string>(
  props: Alternatives<K> & Value<readonly K[]>
): JSX.Element {
  return (
    <ChipGroup
      selection="multiple"
      options={props.options}
      selected={props.value}
      onSelect={props.change}
      disabled={props.disabled}
      label={props.label}
      aria-label={props.accessibleName}
      dataSet={props.dataSet}
    />
  );
}

type SelectionProps<K extends SelectValue> = Named &
  Value<K> & {
    options: readonly Omit<SelectOption<K>, 'preview'>[];
    question?: JSX.Element;
    placeholder?: LocalizedString;
    lookup?: boolean;
    inputDataSet?: Tracking;
  } & (
    | { purpose: Exclude<SelectionPurpose, 'resource'>; management?: never }
    | {
        purpose: 'resource';
        management?: {
          actions: JSX.Element;
          details: (key: K) => RecordDetails | undefined;
          pending: boolean;
          error: JSX.Element;
        };
      }
  );

/** Choose a value from a catalog. Management of records is independent of which value is active. */
export function Selection<K extends SelectValue>(
  props: SelectionProps<K>
): JSX.Element {
  const plan = () =>
    selectionPolicy(props.purpose, props.options.length, props.lookup === true);
  const record: SelectRenderOption<K> = (option, selected, choose) => (
    <Show when={props.management?.details(option.value)}>
      {(details) => (
        <ManagedOption
          details={details()}
          selected={selected}
          unavailable={option.disabled === true}
          pending={props.management?.pending === true}
          choose={choose}
        />
      )}
    </Show>
  );
  return (
    <Select
      options={props.options}
      value={props.value}
      onValueChange={props.change}
      size={plan().size}
      searchable={plan().searchable}
      surfaceTitle={props.question}
      label={props.label}
      aria-label={props.accessibleName}
      placeholder={props.placeholder}
      disabled={props.disabled}
      dataSet={props.dataSet}
      triggerDataSet={props.inputDataSet}
      renderOption={props.management ? record : undefined}
      surfaceExtra={props.management?.actions}
      loading={props.management?.pending}
      error={props.management?.error}
    />
  );
}

import {
  LiveActivityHost,
  LiveSpacePill,
} from '@pkgs/ui-root-client-ts/app-bar';
import { List } from '@pkgs/ui-root-client-ts/list';
import { Popover } from '@pkgs/ui-root-client-ts/popover';
import { createSignal } from 'solid-js';
import { Region } from './semantic-section';
import { Surface } from './semantic-surface';

function OngoingBarPopover(props: {
  title: string;
  label: string;
  placement: 'bar' | 'dock';
  testId?: string | undefined;
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  choices: (close: () => void) => JSX.Element;
}): JSX.Element {
  return (
    <Popover
      label={props.name}
      size="lg"
      placement="bottom-end"
      open={props.open}
      onOpenChange={props.onOpenChange}
      trigger={(trigger) => (
        <LiveSpacePill
          title={props.title}
          label={props.label}
          placement={props.placement}
          testId={props.testId}
          aria-expanded={trigger['aria-expanded']}
          aria-haspopup={trigger['aria-haspopup']}
          aria-controls={trigger['aria-controls']}
          onOpen={trigger.onPress}
        />
      )}
    >
      <Region purpose="switcher">
        <List>{props.choices(() => props.onOpenChange(false))}</List>
      </Region>
    </Popover>
  );
}

export function Ongoing(props: {
  title: string;
  label: string;
  testId?: string;
  name: string;
  choices: (close: () => void) => JSX.Element;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);
  return (
    <LiveActivityHost
      control={(placement) => (
        <Show
          when={placement === 'dock'}
          fallback={
            <OngoingBarPopover
              title={props.title}
              label={props.label}
              placement={placement}
              testId={props.testId}
              name={props.name}
              open={open()}
              onOpenChange={setOpen}
              choices={props.choices}
            />
          }
        >
          <>
            <LiveSpacePill
              title={props.title}
              label={props.label}
              placement={placement}
              testId={props.testId}
              aria-expanded={open()}
              aria-haspopup="dialog"
              onOpen={() => setOpen(true)}
            />
            <Surface
              purpose="activity"
              visible={open()}
              title={props.name}
              onClose={() => setOpen(false)}
            >
              <Region purpose="switcher">
                <List>{props.choices(() => setOpen(false))}</List>
              </Region>
            </Surface>
          </>
        </Show>
      )}
    />
  );
}

export { type Topic, Topics } from './semantic-section';

import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';

import { useDocumentShortcuts } from '@pkgs/ui-root-client-ts/use-document-shortcuts';

import {
  Action,
  type ActionTask,
  Command,
  useContinuation,
} from './semantic-action';
import { Section } from './semantic-section';

export type MoveChoice = {
  readonly id: keyof typeof TASKS;
  readonly label: string;
  readonly testId: string;
  readonly onPress: () => void;
  readonly disabled: boolean;
};

const TASKS = {
  submit: 'accept',
  'exchange-confirm': 'accept',
  shuffle: 'shuffle',
  'sort-alpha': 'list',
  'sort-points': 'list',
  'tile-bag': 'coordinates',
  recall: 'cancel',
  'exchange-cancel': 'cancel',
  undo: 'undo',
  redo: 'redo',
  pass: 'skip',
  exchange: 'exchange',
} satisfies Record<string, ActionTask>;

function MoveTool(props: { action: MoveChoice }): JSX.Element {
  return (
    <Command
      intent="edit-move"
      label={props.action.label}
      disabled={props.action.disabled}
      dataSet={{ testid: props.action.testId }}
      run={() => props.action.onPress()}
    />
  );
}

function CommitMove(props: { action: MoveChoice }): JSX.Element {
  return (
    <Action
      scope="step"
      label={props.action.label}
      disabled={props.action.disabled}
      dataSet={{ testid: props.action.testId, action: props.action.id }}
      run={() => props.action.onPress()}
    />
  );
}

function AlternativeMove(props: {
  action: MoveChoice;
  onDone: () => void;
}): JSX.Element {
  return (
    <Action
      purpose="alternative"
      label={props.action.label}
      task={TASKS[props.action.id]}
      disabled={props.action.disabled}
      dataSet={{ testid: props.action.testId, action: props.action.id }}
      run={() => {
        props.action.onPress();
        props.onDone();
      }}
    />
  );
}

function isPrimary(action: MoveChoice): boolean {
  return action.id === 'submit' || action.id === 'exchange-confirm';
}

function toolIds(actions: readonly MoveChoice[]): readonly MoveChoice['id'][] {
  const ids = actions.map((action) => action.id);
  return ids.includes('exchange-cancel') ? ['exchange-cancel'] : [];
}

function restIds(actions: readonly MoveChoice[]): readonly MoveChoice['id'][] {
  return actions
    .filter((action) => !isPrimary(action))
    .map((action) => action.id)
    .filter((id) => !toolIds(actions).includes(id));
}

function useActionsById(actions: () => readonly MoveChoice[]) {
  return createMemo(
    () => new Map(actions().map((action) => [action.id, action]))
  );
}

function ActionList(props: {
  readonly actions: readonly MoveChoice[];
  readonly ids: readonly MoveChoice['id'][];
  readonly render: (action: () => MoveChoice) => JSX.Element;
}): JSX.Element {
  const byId = useActionsById(() => props.actions);
  return (
    <For each={props.ids}>
      {(id) => <Show when={byId().get(id)}>{props.render}</Show>}
    </For>
  );
}

function MoreList(props: {
  readonly actions: readonly MoveChoice[];
  readonly onDone: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="alternativeActions" name={t`More actions`}>
      <ActionList
        actions={props.actions}
        ids={restIds(props.actions)}
        render={(action) => (
          <AlternativeMove action={action()} onDone={props.onDone} />
        )}
      />
    </Section>
  );
}

/**
 * The rack's commands with the move exposed and bulk actions in More. Choosing one closes the list and returns
 * focus to its button, as does Escape.
 */
export function MoveChoices(props: {
  readonly actions: readonly MoveChoice[];
  readonly testId: string;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const { t } = useLingui();
  const more = useContinuation();
  const primaryIds = () => props.actions.filter(isPrimary).map(({ id }) => id);
  const close = (): void => {
    setOpen(false);
    more.resume();
  };
  useDocumentShortcuts({
    enabled: open,
    onKeyDown: (event) => {
      if (event.key !== 'Escape') return undefined;
      close();
      return true;
    },
  });
  return (
    <Show when={props.actions.length > 0}>
      <Section purpose="wordActions" name={t`Word actions`}>
        <Section purpose="heading">
          <ActionList
            actions={props.actions}
            ids={toolIds(props.actions)}
            render={(action) => <MoveTool action={action()} />}
          />
          <Section purpose="workspace">
            <ActionList
              actions={props.actions}
              ids={primaryIds()}
              render={(action) => <CommitMove action={action()} />}
            />
          </Section>
          <Command
            intent="more-moves"
            continuation={more}
            label={t`More actions`}
            expanded={open()}
            dataSet={{ testid: `${props.testId}-more` }}
            run={() => setOpen((value) => !value)}
          />
        </Section>
        <Show when={open()}>
          <MoreList actions={props.actions} onDone={close} />
        </Show>
      </Section>
    </Show>
  );
}

import { Entry } from './semantic-collection';
import { Narrative } from './semantic-content';

/**
 * A preference with a few named answers, as a settings row: the caption, then
 * its dropdown under it, the way the Appearance row stacks its choice. Every
 * dropdown on the page is one width: the row's text column, up to a form's
 * measure. Keeps a settings page to rows in labelled groups instead of cards
 * of fields.
 */
export function PreferenceSelection<K extends string>(props: {
  dataSet?: Tracking | undefined;
  title: LocalizedString;
  description?: JSX.Element;
  value: K;
  options: readonly { value: K; label: LocalizedString }[];
  change: (next: K) => void;
  disabled?: boolean | undefined;
  selectionDataSet?: Tracking;
}): JSX.Element {
  return (
    <Entry
      behavior="read"
      title={props.title}
      description={
        <Section purpose="preference">
          <Show when={props.description}>
            {(description) => (
              <Narrative purpose="annotation">{description()}</Narrative>
            )}
          </Show>
          <Section purpose="preferenceAnswer">
            <Selection<K>
              purpose="answer"
              value={props.value}
              change={props.change}
              options={props.options}
              disabled={props.disabled}
              accessibleName={props.title}
              dataSet={props.selectionDataSet}
            />
          </Section>
        </Section>
      }
      dataSet={props.dataSet}
    />
  );
}
