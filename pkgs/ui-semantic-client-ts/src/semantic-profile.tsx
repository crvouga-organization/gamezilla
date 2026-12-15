import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Icon } from '@pkgs/ui-root-client-ts/icon';
import { ClockIcon, RefreshCwIcon } from '@pkgs/ui-root-client-ts/icons';
import { ProfileScreenLayout } from '@pkgs/ui-root-client-ts/profile-screen-layout';
import {
  type ScreenRefreshHandler,
  useScreenRefresh,
} from '@pkgs/ui-root-client-ts/pull-to-refresh';
import { useRelativeTimeLabel } from '@pkgs/ui-root-client-ts/relative-time';
import type {
  ScreenBaseAction,
  ScreenBaseBreadcrumb,
} from '@pkgs/ui-root-client-ts/screen-base-types';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import { type Option, optionPolicy, profilePolicy } from './action-policy';
import { messagePlan } from './content-policy';
import { Action, Activate } from './semantic-action';
import { Options } from './semantic-collection';
import { Narrative } from './semantic-content';
import { Portrait, type PortraitPurpose } from './semantic-identity';
import { Section } from './semantic-section';
import { Indicator } from './semantic-status';

type ProfileProps = {
  route: string;
  trail: readonly ScreenBaseBreadcrumb[];
  portrait: JSX.Element;
  identity: JSX.Element;
  children: JSX.Element;
  related?: JSX.Element;
  /** Override pull-to-refresh, or pass `false` to opt out. */
  onRefresh?: ScreenRefreshHandler | false | undefined;
} & (
  | { subject: 'self'; actions: JSX.Element }
  | {
      subject: 'automation';
      refresh: { label: string; pending: boolean; run: () => void };
    }
  | {
      subject: 'member';
      options: readonly Option[];
      optionsName: string;
      actions: JSX.Element;
      requestPending: boolean;
      share?:
        | { label: string; name: string; run: () => void; testId: string }
        | undefined;
    }
);

function profileNavigation(
  props: ProfileProps,
  wide: boolean
): ScreenBaseAction[] {
  if (props.subject === 'automation')
    return [
      {
        label: props.refresh.label,
        loading: props.refresh.pending,
        onClick: props.refresh.run,
        icon: RefreshCwIcon,
        type: 'secondary',
      },
    ];
  if (
    props.subject !== 'member' ||
    profilePolicy({ wide, requestPending: props.requestPending }).context !==
      'navigation'
  )
    return [];
  return props.options.map((item, i) => {
    const row = optionPolicy(item, props.options[i + 1]);
    return {
      label: row.label,
      icon: row.icon,
      onClick: row.onClick,
      disabled: row.disabled,
      type: row.tone ?? 'default',
      cue: row.cue,
      endsGroup: row.endsGroup,
      dataSet: row.dataSet,
      overflow: 'always',
    };
  });
}

function profileTasks(props: ProfileProps, wide: () => boolean): JSX.Element {
  if (props.subject === 'automation') return undefined;
  if (props.subject === 'self') return props.actions;
  const policy = () =>
    profilePolicy({ wide: wide(), requestPending: props.requestPending });
  return (
    <Section purpose="profile">
      {props.actions}
      <Show when={policy().share && props.share}>
        {(share) => (
          <Action
            scope="turn"
            purpose="alternative"
            label={share().label}
            name={share().name}
            task="share"
            run={share().run}
            dataSet={{ testid: share().testId }}
          />
        )}
      </Show>
      <Show when={policy().context === 'identity'}>
        <Options
          scope="profile"
          name={props.optionsName}
          actions={props.options}
        />
      </Show>
    </Section>
  );
}

/** One identity and its tasks, including the navigation actions available when space is limited. */
export function Profile(props: ProfileProps): JSX.Element {
  const mode = useLayoutMode();
  const screenRefresh = useScreenRefresh();
  const wide = () => mode() === 'wide';
  const navigation = createMemo(() => profileNavigation(props, wide()));
  const refresh = (): ScreenRefreshHandler | undefined => {
    if (props.onRefresh === false) return undefined;
    if (props.onRefresh !== undefined) return props.onRefresh;
    if (props.subject === 'automation') return () => props.refresh.run();
    return screenRefresh();
  };
  return (
    <ProfileScreenLayout
      screenId={props.route}
      breadcrumbs={props.trail}
      actions={navigation()}
      onRefresh={refresh()}
      avatar={props.portrait}
      identity={props.identity}
      identityActions={profileTasks(props, wide)}
      identityBanner={props.subject !== 'automation'}
      rail={props.related}
    >
      {props.children}
    </ProfileScreenLayout>
  );
}

type MessageProps = {
  message: {
    readonly title: string;
    readonly subtitle?: string | undefined;
    readonly body?: string | undefined;
    readonly createdAt: string;
    readonly isUnread: boolean;
  };
  unreadLabel: string;
  expired: boolean;
  timeCritical: boolean;
  author: JSX.Element;
  open: (() => void) | undefined;
  testId: string | undefined;
  history: JSX.Element;
  response: 'none' | 'open' | 'choices';
  answers: JSX.Element;
};

type MessagePlan = ReturnType<typeof messagePlan>;
type Letter = { item: MessageProps; plan: () => MessagePlan };

function MessageText(props: Letter & { date: () => JSX.Element }) {
  const item = props.item;
  return (
    <Section purpose="workspace">
      <Narrative
        purpose="notification"
        meaning={item.expired ? 'inactive' : undefined}
      >
        {item.message.title}
      </Narrative>
      <Show when={!props.plan().dateWithReply}>{props.date()}</Show>
      <Show when={item.message.body} keyed>
        {(text) => (
          <Show
            when={item.timeCritical}
            fallback={<Narrative purpose="summary">{text}</Narrative>}
          >
            <Section
              purpose="attribute"
              dataSet={{ 'inbox-urgency': 'time-critical' }}
            >
              <Icon icon={ClockIcon} size="sm" tone="warning" />
              <Narrative purpose="reminder" meaning="warning">
                {text}
              </Narrative>
            </Section>
          </Show>
        )}
      </Show>
    </Section>
  );
}

function messageDate(item: MessageProps) {
  const relative = useRelativeTimeLabel(() => item.message.createdAt);
  const meta = createMemo(() =>
    [relative(), item.message.subtitle].filter(Boolean).join(' · ')
  );
  return () => (
    <Narrative purpose="annotation" testId="notification-card-meta">
      {meta()}
    </Narrative>
  );
}

function receipt(item: MessageProps) {
  return item.testId === undefined
    ? undefined
    : { 'inbox-state': item.message.isUnread ? 'waiting' : 'opened' };
}

function messageTarget(item: MessageProps) {
  return item.open !== undefined && item.response !== 'choices';
}

function MessageContent(props: Letter) {
  const item = props.item;
  const date = messageDate(item);
  const message = () => (
    <MessageText item={item} plan={props.plan} date={date} />
  );
  const headline = () => (
    <Show when={item.open} keyed fallback={message()}>
      {(open) => (
        <Activate
          intent="read-notification"
          run={open}
          testId={
            item.testId === undefined || messageTarget(item)
              ? item.testId
              : item.testId + '-open'
          }
          dataSet={messageTarget(item) ? receipt(item) : undefined}
        >
          {message()}
        </Activate>
      )}
    </Show>
  );
  const answers = createMemo(() => item.answers);
  const history = createMemo(() => item.history);
  const reply = () => (
    <Show when={item.response !== 'none'}>
      <Section
        purpose="answers"
        scope={props.plan().separateReplies ? 'task' : 'item'}
      >
        {answers()}
        <Show when={props.plan().dateWithReply}>{date()}</Show>
      </Section>
    </Show>
  );
  return (
    <Show
      when={props.plan().separateReplies}
      fallback={
        <>
          <Section purpose="body">{headline()}</Section>
          {reply()}
          {history()}
        </>
      }
    >
      <Section purpose="inboxMessage">
        <Section purpose="subject">
          {headline()}
          {history()}
        </Section>
        {reply()}
      </Section>
    </Show>
  );
}

/** An inbox item with a sender, reading action, optional replies and history. */
export function InboxMessage(props: MessageProps) {
  const mode = useLayoutMode();
  const plan = createMemo(() =>
    messagePlan(
      mode(),
      props.response !== 'none',
      props.message.isUnread,
      props.expired
    )
  );
  return (
    <Section
      purpose="notification"
      dataSet={messageTarget(props) ? undefined : receipt(props)}
      testId={messageTarget(props) ? undefined : props.testId}
    >
      <Section purpose="followUp">
        <Indicator
          subject="message"
          unread={plan().unread}
          name={props.unreadLabel}
          dataSet={{ 'inbox-unread': 'true' }}
        />
      </Section>
      {props.author}
      <MessageContent item={props} plan={plan} />
    </Section>
  );
}

import { Combobox } from '@pkgs/ui-root-client-ts/combobox';
import { MultiSelectSwatchGrid } from '@pkgs/ui-root-client-ts/multi-select-swatch-grid';
import { PickerSection } from '@pkgs/ui-root-client-ts/picker-section';
import type { ComboboxOption } from '@pkgs/ui-root-shared-ts/combobox-types';
import { Command } from './semantic-action';
import { Field } from './semantic-field';
export function PortraitSeed(props: {
  /**
   * The draft's own seed, not the effective one: empty while the person is
   * retyping it (the avatar falls back to their default look meanwhile).
   */
  seed: string;
  testId: string;
  onSeedChange: (seed: string) => void;
  onRandomize: () => void;
  onCopy: () => void;
  disabled?: boolean | undefined;
}): JSX.Element {
  const { t } = useLingui();

  return (
    <PickerSection label={<Trans>Seed</Trans>}>
      <Section purpose="editor">
        <Section purpose="field">
          <Field
            meaning="seed"
            value={props.seed}
            placeholder={t`Empty: your default look`}
            onEdit={props.onSeedChange}
            accessibleName={t`Seed`}
            disabled={props.disabled === true}
            dataSet={{ testid: props.testId }}
          />
        </Section>
        <Command
          intent="randomize-seed"
          run={props.onRandomize}
          disabled={props.disabled === true}
          label={t`Randomize`}
        />
        <Command
          intent="copy-seed"
          run={() => props.onCopy()}
          disabled={props.disabled === true}
          label={t`Copy seed`}
        />
      </Section>
    </PickerSection>
  );
}

type ImageSource = (id: string, resolution: number) => string | undefined;
type StyleChoice = {
  readonly selection: string;
  readonly values: readonly string[];
  readonly describe: (id: string) => string;
  readonly artwork: ImageSource;
  readonly choose: (value: string) => void;
  readonly identify: (value: string) => string;
  readonly testId: string;
  readonly searchId: string;
};
type Trait = {
  readonly name: string;
  readonly values: readonly string[];
  readonly selection: string | null;
  readonly artwork: ImageSource;
  readonly choose: (value: string | null) => void;
  readonly testId: string | null;
};
type Attribute =
  | ({ kind: 'style' } & StyleChoice)
  | ({ kind: 'trait' } & Trait);

function portraitOption(
  attribute: Attribute,
  id: string
): ComboboxOption<string> {
  const style = attribute.kind === 'style';
  const label = style ? attribute.describe(id) : id.replace(/^variant/i, '');
  return {
    value: id,
    label,
    searchText: style ? label : id,
    get preview() {
      return (
        <Portrait
          subject="artwork"
          purpose="variantChoice"
          artwork={(pixels) => attribute.artwork(id, pixels)}
        />
      );
    },
    dataSet: style ? { testid: attribute.identify(id) } : undefined,
  };
}

function randomPortraitOption(
  random: string,
  key: string
): ComboboxOption<string> {
  return {
    value: key,
    label: random,
    searchText: random,
    get preview() {
      return <Portrait purpose="variantChoice" subject="random" />;
    },
  };
}

function portraitOptions(
  attribute: Attribute,
  random: string,
  key: string,
  opened: boolean
): ComboboxOption<string>[] {
  if (!opened) {
    if (attribute.kind === 'trait' && attribute.selection === null) {
      return [randomPortraitOption(random, key)];
    }
    const selected = attribute.selection;
    if (selected !== null && attribute.values.includes(selected)) {
      return [portraitOption(attribute, selected)];
    }
    return [];
  }
  const items = attribute.values.map((id) => portraitOption(attribute, id));
  if (attribute.kind === 'trait') {
    items.unshift(randomPortraitOption(random, key));
  }
  return items;
}

export function PortraitAttribute(props: Attribute): JSX.Element {
  const { t } = useLingui();
  const [everOpened, setEverOpened] = createSignal(false);
  const style = () => props.kind === 'style';
  const random = createMemo(() =>
    props.values.reduce(
      (id, v) => (v.length >= id.length ? '_'.repeat(v.length + 1) : id),
      '_'
    )
  );
  const options = createMemo(() =>
    portraitOptions(props, t`Random`, random(), everOpened())
  );
  const name = () => (props.kind === 'trait' ? props.name : t`Style`);
  function pick(value: string) {
    if (props.kind === 'trait' && value === random()) props.choose(null);
    else if (props.values.includes(value)) props.choose(value);
  }
  return (
    <Combobox
      label={name()}
      aria-label={name()}
      options={options()}
      value={props.selection ?? random()}
      onValueChange={pick}
      onOpenChange={(open) => {
        if (open) setEverOpened(true);
      }}
      placeholder={style() ? t`Select style…` : t`Select…`}
      searchPlaceholder={style() ? t`Search styles…` : t`Search…`}
      emptyMessage={style() ? t`No matching styles` : t`No matching options`}
      surfaceTitle={name()}
      triggerDataSet={
        props.testId !== null ? { testid: props.testId } : undefined
      }
      searchDataSet={
        props.kind === 'style' ? { testid: props.searchId } : undefined
      }
    />
  );
}

export function PortraitBackground(props: {
  name: string;
  choices: string[];
  selection: string[];
  choose: (value: string[]) => void;
}): JSX.Element {
  const available = createMemo(() => [
    ...new Set([...props.choices, ...props.selection]),
  ]);
  return (
    <PickerSection label={props.name}>
      <MultiSelectSwatchGrid
        label={null}
        palette={available()}
        defaultPalette={props.choices}
        value={props.selection}
        allowTransparent
        allowCustomEntry={false}
        onChange={(next) => props.choose(next.slice(-1))}
      />
    </PickerSection>
  );
}

type Candidate = { id: string; name: string; searchText: string };
export function MemberSearch<T extends Candidate>(props: {
  results: readonly T[];
  query: string;
  change: (value: string) => void;
  select: (person: T) => void;
  portrait: (person: T, purpose: PortraitPurpose) => JSX.Element;
  state: 'searching' | 'adding' | 'ready';
  identify: (id: string) => string;
  testId: string;
  queryId: string;
}): JSX.Element {
  const { t } = useLingui();
  const options = createMemo(() =>
    props.results.map((person) => ({
      value: person.id,
      label: person.name,
      searchText: person.searchText,
      dataSet: { testid: props.identify(person.id) },
      preview: props.portrait(person, 'candidate'),
    }))
  );
  function select(id: string) {
    const member = props.results.find((result) => result.id === id);
    if (member) props.select(member);
  }
  return (
    <Combobox
      label={t`Add people`}
      surfaceTitle={<Trans>Add people</Trans>}
      options={options()}
      onValueChange={select}
      query={props.query}
      onQueryChange={props.change}
      filterOption={() => true}
      placeholder={t`Search by username`}
      searchPlaceholder={t`Search by username`}
      loading={props.state === 'searching' && options().length === 0}
      disabled={props.state === 'adding'}
      emptyMessage={
        props.query.trim().length > 0 && props.state === 'ready' ? (
          <Trans>No people found</Trans>
        ) : undefined
      }
      triggerDataSet={{ testid: props.testId }}
      searchDataSet={{ testid: props.queryId }}
    />
  );
}

export {
  EditPortrait,
  MatchedParticipant,
  PortraitPreview,
} from './profile-identity';
