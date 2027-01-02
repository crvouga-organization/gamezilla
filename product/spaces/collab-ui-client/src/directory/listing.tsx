import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { IconButton } from '@platform/ui-client/icon-button';
import { RadioIcon, XIcon } from '@platform/ui-client/icons';
import { NameText } from '@platform/ui-client/name-text';
import { Activate } from '@platform/ui-semantic-client/semantic-action';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { People } from '@platform/ui-semantic-client/semantic-identity';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import {
  DeferredSpaceCardActionsMenu,
  SpaceCardGame,
  SpaceCardStarted,
} from './space-card-details';
import {
  type Listing,
  nonEmptyCardFact,
  type SpaceAccess,
  type SpaceCardControlState,
  type SpaceCardData,
  type SpaceCardModeKind,
  type SpaceCardStatusKind,
  SpaceCardTestIds,
  type SpacePerson,
} from './space-card-types';
import styles from './space-tab-card.module.css';
import { SpaceCardMark } from './subject';

export function spaceCardOthers(space: SpaceCardData): readonly SpacePerson[] {
  return space.viewerId === undefined
    ? space.guests
    : space.guests.filter((guest) => guest.id !== space.viewerId);
}

function SpaceHostPhrase(props: {
  readonly space: SpaceCardData;
  readonly oneLine?: boolean | undefined;
}): JSX.Element {
  return (
    <Show
      when={!props.space.hostedByViewer}
      fallback={<Trans>Hosted by you</Trans>}
    >
      <Show when={props.space.host} keyed>
        {(host) => {
          const hostName =
            props.oneLine === true ? host.name : <NameText name={host.name} />;
          return (
            <Show
              when={host.name.trim() !== ''}
              fallback={<Trans>Hosted by a guest</Trans>}
            >
              <Trans>Hosted by {hostName}</Trans>
            </Show>
          );
        }}
      </Show>
    </Show>
  );
}

function spaceCardKnowsWhoIsHere(space: SpaceCardData): boolean {
  return space.hostHere || spaceCardOthers(space).length > 0;
}

function SpaceGuestsPhrase(props: {
  readonly guests: readonly SpacePerson[];
}): JSX.Element {
  const { t } = useLingui();
  const nameOf = (person: SpacePerson | undefined): string =>
    person === undefined || person.name.trim() === '' ? t`Guest` : person.name;
  const others = (): number => Math.max(0, props.guests.length - 1);
  return (
    <Switch fallback={<Trans>No one else here</Trans>}>
      <Match when={props.guests.length === 1}>{nameOf(props.guests[0])}</Match>
      <Match when={props.guests.length === 2}>
        <Trans>
          {nameOf(props.guests[0])} and {nameOf(props.guests[1])}
        </Trans>
      </Match>
      <Match when={props.guests.length > 2}>
        <Trans>
          {nameOf(props.guests[0])} and {others()} others
        </Trans>
      </Match>
    </Switch>
  );
}

function namesHost(space: SpaceCardData): boolean {
  return !space.hostedByViewer && space.host !== null;
}

function statusTone(
  kind: SpaceCardStatusKind | undefined,
  realtime: boolean | undefined
): string {
  if (kind === 'playing' || kind === 'lesson') return 'playing';
  if (kind === 'idle') return 'idle';
  if (kind === 'offline') return 'offline';
  if (realtime === true || kind === 'live' || kind === 'ready') return 'live';
  return 'default';
}

function ModePill(props: {
  readonly spaceId: string;
  readonly kind: SpaceCardModeKind | null | undefined;
  readonly label: string | null | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const labels = (): Readonly<Record<SpaceCardModeKind, string>> => ({
    'vs-human': t`Play with friends`,
    'vs-bot': t`Play a bot`,
    multiplayer: t`Find a match`,
    tournaments: t`Tournaments`,
    puzzle: t`Puzzle Feed`,
    'puzzle-library': t`Puzzle Packs`,
    daily: t`Daily Puzzle`,
    classroom: t`How to play`,
    history: t`History`,
    settings: t`Settings`,
  });
  const text = (): string | null =>
    nonEmptyCardFact(props.label) ??
    (props.kind != null ? labels()[props.kind] : null);
  return (
    <Show when={text()} keyed>
      {(shown) => (
        <span
          class={styles['pill']}
          data-testid={SpaceCardTestIds.mode(props.spaceId)}
        >
          {shown}
        </span>
      )}
    </Show>
  );
}

function StatusPill(props: { readonly space: SpaceCardData }): JSX.Element {
  const { t } = useLingui();
  const labels = (): Readonly<Record<SpaceCardStatusKind, string>> => ({
    playing: t`In progress`,
    lesson: t`In lesson`,
    choosing: t`Choosing game`,
    waiting: t`Waiting`,
    idle: t`Idle`,
    offline: t`Offline`,
    ready: t`Ready`,
    live: t`Live`,
  });
  const text = (): string | null =>
    nonEmptyCardFact(props.space.statusLabel) ??
    (props.space.statusKind !== undefined
      ? labels()[props.space.statusKind]
      : props.space.realtime === true
        ? t`Live`
        : null);
  return (
    <Show when={text()} keyed>
      {(shown) => (
        <span
          class={styles['pill']}
          data-tone={statusTone(props.space.statusKind, props.space.realtime)}
          data-testid={SpaceCardTestIds.status(props.space.spaceId)}
        >
          {shown}
        </span>
      )}
    </Show>
  );
}

function ControlPill(props: {
  readonly spaceId: string;
  readonly state: SpaceCardControlState | undefined;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.state === 'controlling'}>
        <span
          class={styles['pill']}
          data-tone="live"
          data-testid={SpaceCardTestIds.control(props.spaceId)}
        >
          <Trans>In control</Trans>
        </span>
      </Match>
      <Match when={props.state === 'spectating'}>
        <span
          class={styles['pill']}
          data-tone="info"
          data-testid={SpaceCardTestIds.control(props.spaceId)}
        >
          <Trans>Spectating</Trans>
        </span>
      </Match>
      <Match when={props.state === 'released'}>
        <span
          class={styles['pill']}
          data-tone="info"
          data-testid={SpaceCardTestIds.control(props.spaceId)}
        >
          <Trans>Control free</Trans>
        </span>
      </Match>
    </Switch>
  );
}

function SpaceCardActionLabel(props: {
  readonly action: SpaceAccess;
}): JSX.Element {
  return (
    <span class={styles['actionTag']}>
      <Show when={props.action === 'open'} fallback={<Trans>Join</Trans>}>
        <Trans>Open</Trans>
      </Show>
    </span>
  );
}

function useSpaceCardLabel(props: Listing): () => string {
  const { t } = useLingui();
  return () => {
    const action = props.directory.access(props.space);
    if (action === 'open') return t`Open space ${props.space.title}`;
    return t`Join space ${props.space.title}`;
  };
}

function TabCloseButton(props: Listing): JSX.Element {
  const { t } = useLingui();
  const closeHandler = () => {
    const actions = props.directory.cardActions;
    if (actions === undefined) return undefined;
    if (props.space.canStop === true) {
      return actions.onClose ?? actions.onStop;
    }
    if (props.space.canLeave === true) {
      return actions.onClose ?? actions.onLeave;
    }
    return undefined;
  };
  return (
    <Show when={closeHandler()} keyed>
      {(onClose) => (
        <IconButton
          label={t`Close ${props.space.title}`}
          size="sm"
          tooltip="default"
          cue="press-secondary"
          onClick={() => onClose(props.space.spaceId)}
          dataSet={{ testid: SpaceCardTestIds.close(props.space.spaceId) }}
        >
          <XIcon size="sm" color="icon" />
        </IconButton>
      )}
    </Show>
  );
}

function TabSubscribeButton(props: Listing): JSX.Element {
  const { t } = useLingui();
  const toggle = () => props.directory.cardActions?.onToggleSubscribe;
  const subscribed = () => props.space.previewSubscribed === true;
  return (
    <Show when={toggle()} keyed>
      {(onToggle) => (
        <IconButton
          label={
            subscribed()
              ? t`Stop live preview for ${props.space.title}`
              : t`Watch ${props.space.title} live`
          }
          size="sm"
          background={subscribed() ? 'tintSubtle' : undefined}
          tooltip="default"
          cue="press-secondary"
          aria-pressed={subscribed()}
          onClick={() => onToggle(props.space.spaceId)}
          dataSet={{
            testid: SpaceCardTestIds.liveToggle(props.space.spaceId),
          }}
        >
          <RadioIcon size="sm" color={subscribed() ? 'tint' : 'icon'} />
        </IconButton>
      )}
    </Show>
  );
}

function SpacePreviewPeople(props: Listing): JSX.Element {
  const others = (): readonly SpacePerson[] => spaceCardOthers(props.space);
  return (
    <div class={styles['peopleGroup']}>
      <Show
        when={props.space.localOnly !== true}
        fallback={
          <Narrative purpose="byline">
            <Trans>On this device only</Trans>
          </Narrative>
        }
      >
        <Show when={spaceCardKnowsWhoIsHere(props.space)}>
          <Show when={others().length > 0}>
            <People
              audience="space-summary"
              people={others()}
              member={(person, purpose) =>
                props.directory.member(person, purpose)
              }
            />
          </Show>
          <Narrative purpose="byline">
            <SpaceGuestsPhrase guests={others()} />
          </Narrative>
        </Show>
      </Show>
    </div>
  );
}

function SpacePreviewStatusPills(props: {
  readonly space: SpaceCardData;
}): JSX.Element {
  const hasPills = () =>
    props.space.modeKind != null ||
    nonEmptyCardFact(props.space.modeLabel) !== null ||
    props.space.statusKind !== undefined ||
    nonEmptyCardFact(props.space.statusLabel) !== null ||
    props.space.realtime === true ||
    props.space.previewSubscribed === true ||
    (props.space.controlState !== undefined &&
      props.space.controlState !== 'none');
  return (
    <Show when={hasPills()}>
      <div class={styles['pillRow']}>
        <ModePill
          spaceId={props.space.spaceId}
          kind={props.space.modeKind}
          label={props.space.modeLabel}
        />
        <StatusPill space={props.space} />
        <ControlPill
          spaceId={props.space.spaceId}
          state={props.space.controlState}
        />
        <Show when={props.space.previewSubscribed === true}>
          <span class={styles['pill']} data-tone="live">
            <Trans>Watching live</Trans>
          </span>
        </Show>
      </div>
    </Show>
  );
}

type Card = Listing & {
  readonly roomy?: boolean | undefined;
};

function TabCardChrome(props: Listing): JSX.Element {
  return (
    <div class={styles['tabChrome']}>
      <div class={styles['tabIdentity']}>
        <span
          class={styles['tabDot']}
          data-realtime={props.space.realtime ? 'true' : undefined}
          data-status={props.space.statusKind}
          aria-hidden="true"
        />
        <span class={styles['tabTitle']}>{props.space.title}</span>
      </div>
      <div class={styles['tabControls']}>
        <TabSubscribeButton directory={props.directory} space={props.space} />
        <Show when={props.directory.cardActions !== undefined}>
          <DeferredSpaceCardActionsMenu
            space={props.space}
            actions={props.directory.cardActions}
          />
        </Show>
        <TabCloseButton directory={props.directory} space={props.space} />
      </div>
    </div>
  );
}

function TabCardViewport(props: Listing): JSX.Element {
  const label = useSpaceCardLabel(props);
  return (
    <div class={styles['viewportTrigger']}>
      <Activate
        intent="visit-space"
        testId={props.directory.identify(props.space)}
        run={() => props.directory.onOpenSpace(props.space.spaceId)}
        name={label()}
      >
        <div
          class={styles['previewStage']}
          data-testid={props.directory.recordId(props.space.spaceId)}
        >
          <div class={styles['previewHeader']}>
            <SpaceCardMark directory={props.directory} space={props.space} />
            <div class={styles['previewMeta']}>
              <Section purpose="accessory">
                <Section purpose="name">
                  <Show
                    when={nonEmptyCardFact(props.space.gameTitle) !== null}
                    fallback={
                      <Phrase purpose="listing">{props.space.title}</Phrase>
                    }
                  >
                    <SpaceCardGame space={props.space} />
                  </Show>
                </Section>
                <SpaceCardActionLabel
                  action={props.directory.access(props.space)}
                />
              </Section>
              <Show when={namesHost(props.space)}>
                <Narrative purpose="byline">
                  <SpaceHostPhrase space={props.space} oneLine />
                </Narrative>
              </Show>
            </div>
          </div>
          <SpacePreviewStatusPills space={props.space} />
          <div class={styles['previewFooter']}>
            <SpacePreviewPeople
              directory={props.directory}
              space={props.space}
            />
            <SpaceCardStarted space={props.space} />
          </div>
        </div>
      </Activate>
    </div>
  );
}

/**
 * A space represented as an ephemeral browser-tab preview card in a grid:
 * a tab header bar (title, live dot, pin-live toggle, overflow menu, instant
 * close `×`) above a miniature preview stage showing who is there, what game
 * and mode are open, and its live status. Hovering or focusing subscribes to
 * realtime updates automatically.
 */
export function SpaceCardView(props: Card): JSX.Element {
  const notifyHover = (hovering: boolean): void => {
    props.directory.cardActions?.onPreviewHover?.(
      props.space.spaceId,
      hovering
    );
  };

  return (
    <article
      class={styles['tabCard']}
      data-active={props.space.active ? 'true' : undefined}
      data-realtime={props.space.realtime ? 'true' : undefined}
      data-subscribed={props.space.previewSubscribed ? 'true' : undefined}
      data-testid={SpaceCardTestIds.preview(props.space.spaceId)}
      onPointerEnter={() => notifyHover(true)}
      onPointerLeave={() => notifyHover(false)}
      onFocusIn={() => notifyHover(true)}
      onFocusOut={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && event.currentTarget.contains(next)) return;
        notifyHover(false);
      }}
    >
      <TabCardChrome directory={props.directory} space={props.space} />
      <TabCardViewport directory={props.directory} space={props.space} />
    </article>
  );
}

/** Names who hosts the invited space, or says the viewer hosts it. */
export function InvitationHost(props: { space: SpaceCardData }) {
  return <SpaceHostPhrase space={props.space} />;
}
