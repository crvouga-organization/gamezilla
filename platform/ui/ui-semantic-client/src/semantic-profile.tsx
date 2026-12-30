import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Combobox } from '@platform/ui-client/combobox';
import {
  HighlightedText,
  rangesOfMatch,
} from '@platform/ui-client/highlighted-text';
import { Icon } from '@platform/ui-client/icon';
import { ClockIcon, RefreshCwIcon } from '@platform/ui-client/icons';
import { ProfileScreenLayout } from '@platform/ui-client/profile-screen-layout';
import {
  type ScreenRefreshHandler,
  useScreenRefresh,
} from '@platform/ui-client/pull-to-refresh';
import { useRelativeTimeLabel } from '@platform/ui-client/relative-time';
import type {
  ScreenBaseAction,
  ScreenBaseBreadcrumb,
} from '@platform/ui-client/screen-base-types';
import { useLayoutMode } from '@platform/ui-client/use-layout-mode';
import type { ComboboxOption } from '@platform/ui-shared/combobox-types';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import { type Option, optionPolicy, profilePolicy } from './action-policy';
import { messagePlan, type PortraitPurpose } from './content-policy';
import { Action, Activate } from './semantic-action';
import { Options } from './semantic-collection';
import { Narrative } from './semantic-content';
import { Portrait } from './semantic-identity';
import { Section } from './semantic-section';
import { Indicator } from './semantic-status';

type ProfileProps = {
  route: string;
  trail: readonly ScreenBaseBreadcrumb[];
  portrait: JSX.Element;
  identity: JSX.Element;
  children: JSX.Element;
  related?: JSX.Element;
  /**
   * What the profile says at a glance (about, numbers): over the sections on
   * a phone, heading the second column on a desktop.
   */
  summary?: JSX.Element | undefined;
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
          dataSet={{ testid: 'header-overflow-menu' }}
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
      summary={props.summary}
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

/** A person's name as a list row title, the typed part of it emphasised. */
export function MatchedParticipant(props: {
  readonly label: string;
  readonly query: string | undefined;
}): JSX.Element {
  const ranges = createMemo(() =>
    rangesOfMatch(props.label, props.query ?? '')
  );
  return (
    <Show when={ranges().length > 0} fallback={props.label}>
      <HighlightedText
        text={props.label}
        ranges={ranges()}
        variant="rowTitle"
        boldVariant="label"
        numberOfLines={1}
      />
    </Show>
  );
}

type Candidate = { id: string; name: string; searchText: string };

function MemberSearchTrigger(props: {
  readonly adding: boolean;
  readonly disabled: boolean;
  readonly expanded: boolean;
  readonly controls: string;
  readonly testId: string;
  readonly onPress: () => void;
}): JSX.Element {
  return (
    <Action
      scope="choice"
      purpose="alternative"
      task="invite"
      label={<Trans>Add person</Trans>}
      pending={props.adding}
      pendingLabel={<Trans>Adding…</Trans>}
      disabled={props.disabled}
      run={props.onPress}
      opens="dialog"
      expanded={props.expanded}
      controls={props.controls}
      dataSet={{ testid: props.testId }}
    />
  );
}

type MemberSearchProps<T extends Candidate> = {
  results: Pick<readonly T[], 'length' | 'at'>;
  onOpenChange?: ((open: boolean) => void) | undefined;
  query: string;
  change: (value: string) => void;
  select: (person: T) => void;
  portrait: (person: T, purpose: PortraitPurpose) => JSX.Element;
  state: 'searching' | 'adding' | 'ready';
  identify: (id: string) => string;
  testId: string;
  queryId: string;
};

function memberResults<T extends Candidate>(props: MemberSearchProps<T>) {
  const options = new WeakMap<T, ComboboxOption<number>>();
  return {
    get length() {
      return props.results.length;
    },
    at(index: number) {
      const person = props.results.at(index);
      if (!person) return undefined;
      const previous = options.get(person);
      if (previous?.value === index) return previous;
      const option = {
        value: index,
        label: person.name,
        get dataSet() {
          return { testid: props.identify(person.id) };
        },
        get preview() {
          return props.portrait(person, 'candidate');
        },
      };
      options.set(person, option);
      return option;
    },
  };
}

export function MemberSearch<T extends Candidate>(
  props: MemberSearchProps<T>
): JSX.Element {
  const { t } = useLingui();
  const results = memberResults(props);
  function select(index: number) {
    const member = props.results.at(index);
    if (member) props.select(member);
  }
  return (
    <Combobox
      label={t`Add person`}
      surfaceTitle={<Trans>Add person</Trans>}
      results={results}
      onOpenChange={props.onOpenChange}
      onValueChange={select}
      query={props.query}
      onQueryChange={props.change}
      placeholder={t`Search by username`}
      searchPlaceholder={t`Search by username`}
      loading={props.state === 'searching' && results.length === 0}
      disabled={props.state === 'adding'}
      emptyMessage={
        props.query.trim().length > 0 && props.state === 'ready' ? (
          <Trans>No people found</Trans>
        ) : undefined
      }
      renderTrigger={(trigger) => (
        <MemberSearchTrigger
          adding={props.state === 'adding'}
          disabled={trigger.disabled}
          expanded={trigger.expanded}
          controls={trigger.controls}
          testId={props.testId}
          onPress={trigger.onPress}
        />
      )}
      searchDataSet={{ testid: props.queryId }}
    />
  );
}
