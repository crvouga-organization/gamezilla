import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal } from 'solid-js';
import {
  SPACE_SETTINGS_HOME,
  type SpaceManagementPage,
} from './space-management-context';
import { SpaceManagementView } from './space-management-view';
import {
  SpaceMemberRosterView,
  type SpaceMemberRosterViewProps,
  type SpaceMemberRow,
} from './space-member-roster-view';
import type { SpacePerson } from './space-person-view';
import {
  type SpaceAddCandidate,
  type SpaceAddOutcome,
  SpaceShareAddPeopleFeedback,
  SpaceShareAddPeopleView,
} from './space-share-add-people-view';
import {
  SpaceSharingPanel,
  type SpaceSharingPanelProps,
} from './space-sharing-panel';
import { HOSTED_SPACE, SAM } from './spaces-story.example';
import type { SpaceAudience, SpaceDiscovery } from './use-space-discovery';

export type SharingExampleProps = SpaceSharingPanelProps & {
  readonly peopleStatus: 'loading' | 'ready';
  readonly people: readonly SpacePerson[];
  readonly hostId: string | null;
  readonly viewerId?: string | undefined;
  readonly onRemovePerson: (person: SpacePerson) => void;
  readonly onClose: () => void;
  readonly anyoneCanFind?: boolean | undefined;
  readonly initialPage?: SpaceManagementPage | undefined;
};

function useDiscoveryExample(
  initial: () => SpaceAudience = () => ({ visibility: 'public', anyone: false })
): Accessor<SpaceDiscovery> {
  const [anyone, change] = createSignal(() => initial().anyone);
  return () => ({
    visibility: initial().visibility,
    anyone: anyone(),
    change: (next) => void change(next),
  });
}

export function exampleAddition(props: {
  readonly person: SpacePerson;
  readonly denied?: (() => JSX.Element) | undefined;
  readonly outcome?: SpaceAddOutcome | undefined;
  readonly onPick?: (person: SpaceAddCandidate) => void;
  readonly onRetry?: () => void;
}) {
  const [query, change] = createSignal('');
  const [outcome, report] = createSignal<SpaceAddOutcome | undefined>(
    () => props.outcome
  );
  const access = props.denied
    ? ({ allowed: false, notice: props.denied() } as const)
    : ({ allowed: true } as const);
  const candidate = { ...props.person, searchText: props.person.name };
  const candidates = () =>
    outcome()?.kind !== 'added' &&
    candidate.searchText.includes(query().trim().toLowerCase())
      ? [candidate]
      : [];
  const retry = () => props.onRetry?.();
  return {
    trigger: (
      <SpaceShareAddPeopleView
        query={query()}
        onQueryChange={change}
        candidates={candidates()}
        searching={false}
        adding={false}
        access={access}
        onPick={(person) => {
          props.onPick?.(person);
          report({ kind: 'added', name: person.name });
        }}
        outcome={outcome()}
        onRetry={retry}
      />
    ),
    feedback: (
      <SpaceShareAddPeopleFeedback
        access={access}
        outcome={outcome()}
        onRetry={retry}
      />
    ),
  };
}

function accessRows(props: {
  readonly people: readonly SpacePerson[];
  readonly hostId: string | null;
  readonly viewerId?: string | undefined;
}): SpaceMemberRow[] {
  return props.people.map((person, index) => {
    const isYou = props.viewerId === person.id;
    const isHost = props.hostId === person.id;
    const online = isYou || isHost || index === 1;
    return {
      actor: { id: person.id, clientId: `${person.id}-tab` },
      person,
      isYou,
      devices: online
        ? {
            connected: [{ here: isYou, inControl: true }],
            controllerAbsent: false,
          }
        : null,
      idle: false,
      isHost,
    };
  });
}

export function SharingExample(props: SharingExampleProps): JSX.Element {
  const [visible, setVisible] = createSignal(true);
  const [page, navigate] = createSignal<SpaceManagementPage>(
    () => props.initialPage ?? { area: 'people', tab: 'people' }
  );
  const discovery = useDiscoveryExample(
    () =>
      props.audience ?? {
        visibility: 'public',
        anyone: props.anyoneCanFind === true,
      }
  );
  return (
    <SpaceManagementView
      visible={visible()}
      page={page()}
      onNavigate={(next) => navigate(next)}
      onClose={() => {
        setVisible(false);
        props.onClose();
      }}
      spaceName={HOSTED_SPACE.title}
      canManage={props.canManage}
      discovery={props.canManage ? discovery() : undefined}
      invitation={() => (
        <SpaceSharingPanel
          onPrepare={props.onPrepare}
          localOnly={props.localOnly}
          onShare={props.onShare}
          shareMode={props.shareMode}
          canManage={props.canManage}
          addPeople={props.addPeople}
          addPeopleFeedback={props.addPeopleFeedback}
          youHost={
            props.viewerId !== undefined && props.viewerId === props.hostId
          }
          audience={discovery()}
        />
      )}
      people={
        <SpaceMemberRosterView
          loading={props.peopleStatus === 'loading'}
          members={accessRows({
            people: props.people,
            hostId: props.hostId,
            viewerId: props.viewerId,
          })}
          onRemove={props.canManage ? props.onRemovePerson : undefined}
          canInvite
        />
      }
    />
  );
}

type PeopleExampleProps = SpaceMemberRosterViewProps & {
  readonly onClose: () => void;
  readonly onShare?: (() => void) | undefined;
  readonly onActivity?: (() => void) | undefined;
  readonly settings?: boolean | undefined;
  readonly guest?: boolean | undefined;
  readonly presenceOnly?: boolean | undefined;
  readonly onRename?: (() => void) | undefined;
};

export function PeopleExample(props: PeopleExampleProps): JSX.Element {
  const manages = () => props.guest !== true;
  const discovery = useDiscoveryExample();
  const settingsManager = () => props.settings === true && manages();
  const [page, navigate] = createSignal<SpaceManagementPage>(
    (): SpaceManagementPage =>
      props.settings
        ? SPACE_SETTINGS_HOME[settingsManager() ? 'manager' : 'member']
        : { area: 'people', tab: 'people' }
  );
  return (
    <SpaceManagementView
      page={page()}
      onNavigate={(next) => navigate(next)}
      onClose={() => props.onClose()}
      spaceName={HOSTED_SPACE.title}
      onRename={props.onRename}
      canManage={settingsManager()}
      discovery={settingsManager() ? discovery() : undefined}
      presenceOnly={props.presenceOnly}
      onActivity={props.onActivity}
      invitation={() => {
        const add = manages() ? exampleAddition({ person: SAM }) : undefined;
        return (
          <SpaceSharingPanel
            canManage={manages()}
            youHost={manages()}
            audience={discovery()}
            addPeople={add?.trigger}
            addPeopleFeedback={add?.feedback}
            onShare={() => {
              props.onShare?.();
              return Promise.resolve();
            }}
          />
        );
      }}
      people={
        <SpaceMemberRosterView
          onInvited={props.presenceOnly ? undefined : props.onClose}
          onSafety={props.onSafety}
          participants={props.participants}
          members={props.members}
          onRemove={
            props.presenceOnly || props.guest ? undefined : props.onRemove
          }
          canInvite={!props.presenceOnly}
        />
      }
    />
  );
}
