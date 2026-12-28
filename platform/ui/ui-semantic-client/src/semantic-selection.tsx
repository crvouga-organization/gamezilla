import type { LocalizedString } from '@platform/i18n-shared/localized-string';
import { Checkbox } from '@platform/ui-client/checkbox';
import { Chip, type ChoiceArtwork, ChoiceMark } from '@platform/ui-client/chip';
import { ChipGroup } from '@platform/ui-client/chip-group';
import { FieldName } from '@platform/ui-client/field-label';
import { CheckIcon } from '@platform/ui-client/icons';
import { Pressable } from '@platform/ui-client/pressable';
import { ResponsiveSurface } from '@platform/ui-client/responsive-surface';
import { SegmentedControl } from '@platform/ui-client/segmented-control';
import { Select, SelectDialogTrigger } from '@platform/ui-client/select';
import { StackHorizontal, StackVertical } from '@platform/ui-client/stack';
import {
  ProgressionList,
  type ProgressionListItem,
} from '@platform/ui-client/step-track';
import { P } from '@platform/ui-client/text';
import { useThemeLayout } from '@platform/ui-client/theme-context';
import type {
  SelectOption,
  SelectRenderOption,
  SelectValue,
} from '@platform/ui-shared/select-types';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import {
  type ChoicePurpose,
  type Named,
  type SelectionPurpose,
  selectionPolicy,
  surfacePolicy,
  type Value,
  type Viewport,
} from './interaction-policy';
import type { Tracking } from './structure-policy';

export type { ProgressionListItem };

/** An ordered sequence of progression steps rendered along a connected vertical rail. */
export function ProgressionSteps(props: {
  readonly title?: JSX.Element | undefined;
  readonly summary?: JSX.Element | undefined;
  readonly items: readonly ProgressionListItem[];
  readonly dataSet?: Tracking | undefined;
}): JSX.Element {
  return (
    <ProgressionList
      title={props.title}
      summary={props.summary}
      items={props.items}
      dataSet={props.dataSet}
    />
  );
}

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
  props: Named &
    Value<boolean> & { partial?: boolean | undefined; labelledByHeading?: true }
): JSX.Element {
  return (
    <Checkbox
      checked={props.value}
      onToggle={props.change}
      label={
        props.label ??
        (props.labelledByHeading ? undefined : props.accessibleName)
      }
      aria-label={props.accessibleName}
      disabled={props.disabled}
      dataSet={props.dataSet}
      indeterminate={props.partial}
    />
  );
}

export type { ChoiceArtwork } from '@platform/ui-client/chip';

type Illustrated = { art?: ChoiceArtwork | undefined };

function fullyIllustrated(options: readonly Illustrated[]): boolean {
  return options.every(({ art }) => art?.lines && art.accent);
}

function useChoiceArtwork(options: () => readonly Illustrated[]) {
  const complete = createMemo(() => fullyIllustrated(options()));
  return (art: ChoiceArtwork | undefined, compact: boolean) =>
    complete() && art ? <ChoiceMark art={art} compact={compact} /> : undefined;
}
export type Alternative<K extends string, Label = string> = {
  key: K;
  label: Label;
  art?: ChoiceArtwork | undefined;
  testid?: string | undefined;
};

type Alternatives<K extends string, Label = string> = Named & {
  help?: JSX.Element | undefined;
  options: readonly Alternative<K, Label>[];
};

type GroupedChoice = {
  purpose?: 'gallery';
  help?: JSX.Element | undefined;
  surfaceHelp?: JSX.Element | undefined;
  title: string;
  value: string;
  label: JSX.Element;
  dataSet: Tracking;
  children: (close: () => void) => JSX.Element;
};

function SetupPicker(props: GroupedChoice): JSX.Element {
  const { layout } = useThemeLayout();
  const [open, setOpen] = createSignal(false);
  const close = () => setOpen(false);
  return (
    <>
      <SelectDialogTrigger
        title={props.title}
        help={props.help}
        label={props.label}
        open={open()}
        onOpen={() => setOpen(true)}
        dataSet={{ ...props.dataSet, value: props.value }}
      />
      <ResponsiveSurface
        title={props.title}
        help={props.surfaceHelp}
        size={props.purpose === 'gallery' ? 'large' : 'medium'}
        visible={open()}
        onClose={close}
        presentation={surfacePolicy.panel(layout(), 'grouped')}
      >
        <StackVertical gap="lg" dataSet={{ 'setup-picker': 'grouped' }}>
          {props.children(close)}
        </StackVertical>
      </ResponsiveSurface>
    </>
  );
}

type SetupAnswersProps<K extends string> = Alternatives<K, JSX.Element> &
  Value<K> & {
    placeholder?: LocalizedString;
    /** An `assignment` hands something to someone at once, so its answers always wait in a list. */
    purpose?: 'assignment' | undefined;
  };

// The rules for choices stay beside their only user: interaction-policy.ts is
// startup code, and nothing at startup asks for a choice.
const LETTER_WIDTH = 7.5;

function textWidth(label: JSX.Element): number {
  return typeof label === 'string'
    ? label.length * LETTER_WIDTH
    : Number.POSITIVE_INFINITY;
}

const SEGMENTS = { most: 4, row: 246, gap: 4, padding: 8 } as const;

function compareTogether(
  purpose: ChoicePurpose,
  labels: readonly string[]
): boolean {
  const count = labels.length;
  if (purpose !== 'preference' && purpose !== 'sort') return false;
  if (count === 0 || count > SEGMENTS.most) return false;
  const room =
    (SEGMENTS.row - SEGMENTS.gap * (count - 1)) / count - SEGMENTS.padding;
  return labels.every((label) =>
    label.split(' ').every((word) => textWidth(word) <= room)
  );
}

const CHIPS = {
  most: 6,
  rows: 2,
  row: 288,
  gap: 8,
  frame: 26,
  mark: 34,
} as const;

function chipRows(
  options: readonly (Illustrated & { label: JSX.Element })[]
): number {
  const frame = CHIPS.frame + (fullyIllustrated(options) ? CHIPS.mark : 0);
  let rows = 1;
  let filled = 0;
  for (const { label } of options) {
    const width = frame + textWidth(label);
    if (width > CHIPS.row) return Number.POSITIVE_INFINITY;
    filled += (filled === 0 ? 0 : CHIPS.gap) + width;
    if (filled > CHIPS.row) {
      rows += 1;
      filled = width;
    }
  }
  return rows;
}

function setupPlacement<K extends string>(
  view: Viewport,
  { purpose, options }: Pick<SetupAnswersProps<K>, 'purpose' | 'options'>
) {
  const count = options.length;
  const together =
    count === 2 ||
    (count > 2 && count <= CHIPS.most && chipRows(options) <= CHIPS.rows);
  if (together && purpose !== 'assignment') return 'inline';
  const listHeight = count * 48;
  if (listHeight <= Math.min(288, view.height * 0.4)) return 'dropdown';
  const fitsDialog = listHeight + 96 <= view.height * 0.85;
  return surfacePolicy.panel(view, fitsDialog ? 'grouped' : 'directory');
}

export const choicePolicy = {
  together: compareTogether,
  setup: setupPlacement,
};

/**
 * One answer of a setup form. Two answers, and up to six short ones, stand
 * side by side; more or longer ones open as a list.
 */
export function SetupChoice<K extends string>(
  props: SetupAnswersProps<K> | GroupedChoice
): JSX.Element {
  if ('children' in props) return <SetupPicker {...props} />;
  const { layout } = useThemeLayout();
  const placement = createMemo(() => setupPlacement(layout(), props));
  const mark = useChoiceArtwork(() => props.options);
  const presentation = () => {
    const surface = placement();
    return surface === 'inline' ? undefined : surface;
  };
  return (
    <Show
      when={placement() === 'inline'}
      fallback={
        <Select
          size="lg"
          help={props.help}
          label={props.label ?? props.accessibleName}
          aria-label={props.accessibleName}
          placeholder={props.placeholder}
          surfacePresentation={presentation()}
          surfaceTitle={props.label ?? props.accessibleName}
          triggerDataSet={{ ...props.dataSet, value: props.value }}
          options={props.options.map(({ key, label, testid, art }) => ({
            value: key,
            get preview() {
              return mark(art, false);
            },
            label,
            dataSet: testid ? { testid } : undefined,
          }))}
          value={props.value}
          onValueChange={props.change}
          disabled={props.disabled}
        />
      }
    >
      <ChipGroup
        help={props.help}
        inline
        options={props.options.map((item) => ({
          ...item,
          get icon() {
            return mark(item.art, true);
          },
        }))}
        selected={props.value}
        onSelect={props.change}
        disabled={props.disabled}
        label={props.label ?? props.accessibleName}
        aria-label={props.accessibleName}
        dataSet={{ ...props.dataSet, value: props.value }}
      />
    </Show>
  );
}

/** One of a small set of named alternatives that can be compared directly. */
export function Choice<K extends string>(
  props: Alternatives<K> &
    Value<K> & { purpose: ChoicePurpose; labelledByHeading?: true }
): JSX.Element {
  const mark = useChoiceArtwork(() => props.options);
  const together = () =>
    props.accessibleName !== undefined &&
    compareTogether(
      props.purpose,
      props.options.map(({ label }) => label)
    );
  return (
    <Show
      when={together()}
      fallback={
        <ChipGroup
          help={props.help}
          options={props.options.map((item) => ({
            ...item,
            get icon() {
              return mark(item.art, true);
            },
          }))}
          selected={props.value}
          onSelect={props.change}
          disabled={props.disabled}
          label={
            props.label ??
            (props.labelledByHeading ? undefined : props.accessibleName)
          }
          aria-label={props.accessibleName}
          dataSet={props.dataSet}
        />
      }
    >
      <StackVertical gap="xs">
        <Show when={!props.labelledByHeading}>
          <FieldName help={props.help}>{props.accessibleName}</FieldName>
        </Show>
        <SegmentedControl
          segments={props.options}
          selected={props.value}
          onSelect={props.change}
          disabled={props.disabled}
          aria-label={props.accessibleName}
          dataSet={props.dataSet}
        />
      </StackVertical>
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
      help={props.help}
      selection="multiple"
      options={props.options}
      selected={props.value}
      onSelect={props.change}
      disabled={props.disabled}
      label={props.label ?? props.accessibleName}
      aria-label={props.accessibleName}
      dataSet={props.dataSet}
    />
  );
}

type SelectionProps<K extends SelectValue> = Named &
  Value<K> & {
    options: readonly Omit<SelectOption<K>, 'preview'>[];
    labelledByHeading?: true;
    question?: JSX.Element;
    help?: JSX.Element;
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
      help={props.help}
      label={
        props.label ??
        (props.labelledByHeading ? undefined : props.accessibleName)
      }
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

import { LiveActivityHost, LiveSpacePill } from '@platform/ui-client/app-bar';
import { List } from '@platform/ui-client/list';
import { Popover } from '@platform/ui-client/popover';
import { createSignal } from 'solid-js';
import { Region, Section } from './semantic-section';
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
              purpose="details"
              visible={open()}
              title={props.name}
              onClose={() => setOpen(false)}
            >
              <List>{props.choices(() => setOpen(false))}</List>
            </Surface>
          </>
        </Show>
      )}
    />
  );
}

export { type Topic, Topics } from './semantic-section';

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
              labelledByHeading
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
