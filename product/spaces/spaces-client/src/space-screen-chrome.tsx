import { createBoundedCache } from '@platform/cache-shared/bounded-cache';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { portraitArtwork } from '@platform/ui-semantic-client/semantic-identity';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { useMyId } from '@product/auth-client/use-current-user';
import type { MembershipTheme } from '@product/permissions-shared/membership-themes';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { renderAvatarSvg } from '@product/profile-client/avatar-style';
import {
  parseAvatarConfig,
  resolveAvatarSeed,
} from '@product/profile-shared/avatar-config';
import type {
  SpacePersonCapability,
  SpacePresencePerson,
  SpaceReferences,
  SpacePerson as SpaceShellPerson,
  SpaceUpdate,
} from '@product/space-ui-client/visit';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  getOwner,
  merge,
  runWithOwner,
  Show,
  useContext,
} from 'solid-js';
import { SpaceHostOfflineNotice } from './space-connection-notice';
import { SpaceDeviceControlProvider } from './space-device-control-bar';
import { SpaceGameInvites } from './space-management-context';
import type { SpacePerson } from './space-person-view';
import {
  useSpaceParticipants,
  useSpacePresenceFaces,
} from './space-presence-strip';
import { SpaceRefusedChangeNotice } from './space-refused-change-notice';
import {
  SpaceLiveNoticeContext,
  SpaceScreenChromeContext,
  spaceBackName,
} from './space-screen-chrome-context';
import {
  type SpaceOverlays,
  SpaceScreenOverlays,
  useSpaceOverlays,
} from './space-screen-overlays';
import { spaceScreenPeople, spaceScreenPresence } from './space-screen-people';
import { useSpaceSessionUi } from './space-session-ui-context';
import {
  useSpacesNavBack,
  useSpacesNavBackLabel,
  useSpacesNavPlace,
  useSpacesNavTitle,
} from './spaces-nav-context';
import { useIdleMemberIds } from './use-idle-members';
import { useSpaceActivity } from './use-space-activity-pill';
import { useSpaceAccess } from './use-space-can';
import { useSpaceIdentity } from './use-space-display-title';
import { useSpaceFeed } from './use-space-feed';
import type { SpaceHostMembershipDisplay } from './use-space-host-membership-display';
import { useSpacePerson } from './use-space-people';
import { useSpaceTheme } from './use-space-theme';

export type SpaceDetailStatus = 'loading' | 'ready';

export type SpaceScreenChromeValue = {
  readonly spaceId: string;
  readonly theme?: MembershipTheme | undefined;
  readonly spaceName: string;
  readonly title: string;
  readonly runsRoom: boolean;
  readonly hostName: string;
  readonly presentCount?: number;
  readonly inviting?: boolean | undefined;
  readonly presentPeople?: readonly SpacePresencePerson[] | undefined;
  readonly people: readonly SpaceShellPerson[];
  readonly hostOffline: boolean;
  readonly status: SpaceDetailStatus;
  readonly onBack: () => void;
  readonly backLabel: string | undefined;
  readonly backDisabled?: boolean | undefined;
  readonly onShare?: (() => void) | undefined;
  readonly onMembers: () => void;
  readonly onActivity?: (() => void) | undefined;
  readonly activity?: SpaceUpdate | null | undefined;
  readonly onSettings: (() => void) | undefined;
  readonly onLeave: (() => void) | undefined;
  readonly onStop: (() => void) | undefined;
  readonly endActionPending?: boolean | undefined;
  readonly onMinimize: () => void;
  readonly onPersonAction: (personId: string, action: string) => void;
  readonly personCapabilities: readonly SpacePersonCapability[];
  readonly testIds: SpaceReferences;
};

function usePresentPeople(
  host: Accessor<SpaceHostMembershipDisplay | null>,
  participants: ReturnType<typeof useSpaceParticipants>
): Accessor<readonly SpacePresencePerson[]> {
  const faces = useSpacePresenceFaces(participants);
  const myId = useMyId();
  const idle = useIdleMemberIds();
  return createMemo(() =>
    spaceScreenPresence({
      faces: faces().map((face) => ({
        id: face.actor.id,
        name: face.person?.name ?? null,
      })),
      hostId: host()?.profileId ?? null,
      myId: myId(),
      idle: idle(),
    })
  );
}

function usePeople(
  host: Accessor<SpaceHostMembershipDisplay | null>,
  participants: ReturnType<typeof useSpaceParticipants>
): Accessor<readonly SpaceShellPerson[]> {
  const faces = useSpacePresenceFaces(participants);
  const myId = useMyId();
  const idle = useIdleMemberIds();
  const art = createBoundedCache<string, string>(64);
  const svg = (person: SpacePerson): string | undefined => {
    const config = parseAvatarConfig(person.avatarConfig);
    if (config === null) return undefined;
    const key = `${person.id}\n${person.avatarConfig ?? ''}`;
    const cached = art.get(key);
    if (cached !== undefined) return cached;
    const rendered = portraitArtwork('participant', (resolution) =>
      renderAvatarSvg(
        { ...config, seed: resolveAvatarSeed(config, person.id) },
        resolution
      )
    );
    if (rendered !== undefined) art.set(key, rendered);
    return rendered;
  };
  return createMemo(() =>
    spaceScreenPeople({
      faces: faces().map((face) => ({
        id: face.actor.id,
        name: face.person?.name ?? null,
        svg: face.person === null ? undefined : svg(face.person),
      })),
      hostId: host()?.profileId ?? null,
      myId: myId(),
      idle: idle(),
    })
  );
}

function useLazy<T>(create: () => Accessor<T>): Accessor<T> {
  const owner = getOwner();
  let made: Accessor<T> | undefined;
  return () => {
    made ??= runWithOwner(owner, create);
    if (made === undefined) throw new Error('useLazy: owner disposed');
    return made();
  };
}

function useBack(title: Accessor<string>) {
  const { t } = useLingui();
  const sessionUi = useSpaceSessionUi();
  const registered = useSpacesNavBack();
  const label = useSpacesNavBackLabel();
  const place = useSpacesNavPlace();
  const session = useSpaceSessionStatus();
  const name = createMemo(() =>
    spaceBackName({
      place: place(),
      hasBack: registered() !== null,
      backLabel: label(),
      room: title(),
    })
  );
  return {
    onBack: (): void => (registered() ?? sessionUi.onPressHome)(),
    label: (): string | undefined => {
      if (registered() === null) return undefined;
      const where = name();
      return where === undefined ? t`Back` : t`Back to ${where}`;
    },
    disabled: (): boolean =>
      registered() !== null && (session?.readOnly ?? false),
    testId: (): string =>
      registered() === null ? Handles.spaceBackToSpaces : Handles.navBack,
  };
}

function usePersonAction(
  people: Accessor<readonly SpaceShellPerson[]>,
  overlays: SpaceOverlays
): (personId: string, action: string) => void {
  return (personId, action) => {
    if (action === 'inviteFriend') overlays.openSharing();
    if (action === 'seeDetails' || action === 'seeMyDetails')
      overlays.openMembers();
    if (action !== 'removeFromSpace') return;
    const person = people().find((each) => each.id === personId);
    if (person === undefined) return;
    overlays.setRemoving({
      id: person.id,
      name: person.name,
      avatarConfig: null,
      bot: false,
    });
  };
}

export type SpaceScreenChromeProviderProps = {
  readonly checkingHost?: boolean;
  readonly hostOffline: boolean;
  readonly status: SpaceDetailStatus;
  readonly children: JSX.Element;
};

function useSpaceChromeSources() {
  const sessionUi = useSpaceSessionUi();
  const spaceId = (): string => sessionUi.spaceId;
  const { title, host } = useSpaceIdentity(spaceId);
  const theme = useLazy(() => useSpaceTheme(spaceId));
  const { can, roleKnown } = useSpaceAccess(spaceId);
  const canStop = can(PERMISSION.spacesStop);
  const canManage = can(PERMISSION.spacesManageMembers);
  const canRename = can(PERMISSION.spacesRename);
  const hostPerson = useSpacePerson(() => host()?.profileId ?? null);
  const participants = useLazy(useSpaceParticipants);
  const presentPeople = useLazy(() => usePresentPeople(host, participants));
  const people = useLazy(() => usePeople(host, participants));
  const back = useBack(title);
  const screenTitle = useSpacesNavTitle();
  const place = useSpacesNavPlace();
  const overlays = useSpaceOverlays();
  const canLeave = can(PERMISSION.spacesLeave);
  const runsRoom = can(PERMISSION.spacesRunRoom);
  const items = useSpaceFeed();
  const { activity, describe } = useSpaceActivity(items, overlays.activityOpen);
  return {
    feed: { items, describe },
    activity,
    sessionUi,
    spaceId,
    theme,
    title,
    canStop,
    canManage,
    canRename,
    hostPerson,
    participants,
    presentPeople,
    people,
    back,
    screenTitle,
    place,
    overlays,
    canLeave,
    roleKnown,
    runsRoom,
  };
}

type SpaceChromeSources = ReturnType<typeof useSpaceChromeSources>;

function chromeTestIds(backTestId: string) {
  return {
    back: backTestId,
    title: Handles.spaceTitle,
    people: Handles.spaceMembersButton,
    activity: Handles.spaceActivityButton,
    settings: Handles.spaceSettings,
    minimize: Handles.spaceClose,
    name: Handles.spaceName,
    leave: Handles.spaceLeave,
    stop: Handles.spaceStop,
  };
}

function spaceChromeHandlers(sources: SpaceChromeSources) {
  return {
    onBack: sources.back.onBack,
    onShare: sources.overlays.openSharing,
    onMembers: sources.overlays.openMembers,
    onActivity: sources.overlays.openActivity,
    onSettings: () => sources.overlays.openSettings(sources.canManage()),
    onMinimize: () => sources.sessionUi.onPressHome(),
    onPersonAction: usePersonAction(sources.people, sources.overlays),
  };
}

function hostIsAlone(
  sources: SpaceChromeSources,
  status: SpaceScreenChromeValue['status']
): boolean | undefined {
  if (!sources.runsRoom()) return undefined;
  return status === 'ready' && sources.participants().length === 1;
}

function spaceChromeEndActions(sources: SpaceChromeSources) {
  return {
    get onLeave() {
      return sources.canLeave() ? sources.sessionUi.onRequestLeave : undefined;
    },
    get onStop() {
      return sources.canStop() ? sources.sessionUi.onRequestStop : undefined;
    },
    get endActionPending() {
      return !sources.roleKnown();
    },
  };
}

const NO_PERSON_CAPABILITIES: readonly SpacePersonCapability[] = [];

function spaceChromeValue(
  sources: SpaceChromeSources,
  props: SpaceScreenChromeProviderProps
): SpaceScreenChromeValue {
  return merge(spaceChromeHandlers(sources), spaceChromeEndActions(sources), {
    personCapabilities: NO_PERSON_CAPABILITIES,
    get spaceId() {
      return sources.spaceId();
    },
    get spaceName() {
      return sources.title();
    },
    get theme() {
      return sources.theme();
    },
    get title() {
      return sources.screenTitle() ?? sources.place() ?? sources.title();
    },
    get runsRoom() {
      return sources.runsRoom();
    },
    get hostName() {
      return sources.hostPerson()?.name ?? '';
    },
    get presentCount() {
      return sources.participants().length;
    },
    get inviting() {
      return hostIsAlone(sources, props.status);
    },
    get presentPeople() {
      return sources.presentPeople();
    },
    get people() {
      return sources.people();
    },
    get hostOffline() {
      return props.hostOffline;
    },
    get status() {
      return props.status;
    },
    get backLabel() {
      return sources.back.label();
    },
    get backDisabled() {
      return sources.back.disabled();
    },
    get activity() {
      return sources.activity();
    },
    get testIds() {
      return chromeTestIds(sources.back.testId());
    },
  });
}

/**
 * Provides {@link useSpaceScreenChrome} to every screen in an active space,
 * and owns everything it opens (`./space-screen-overlays`).
 */
export function SpaceScreenChromeProvider(
  props: SpaceScreenChromeProviderProps
): JSX.Element {
  const sources = useSpaceChromeSources();
  const value = spaceChromeValue(sources, props);
  return (
    <SpaceScreenChromeContext value={value}>
      <SpaceGameInvites>
        <SpaceLiveNoticeContext value={true}>
          <SpaceDeviceControlProvider
            runsRoom={value.runsRoom}
            hostName={value.hostName}
            hostOffline={value.hostOffline}
            checking={props.status === 'loading' || props.checkingHost === true}
          >
            {props.children}
            <SpaceScreenOverlays
              spaceId={sources.spaceId()}
              spaceName={sources.title()}
              canManage={sources.canManage()}
              canRename={sources.canRename()}
              overlays={sources.overlays}
              feed={sources.feed}
            />
          </SpaceDeviceControlProvider>
        </SpaceLiveNoticeContext>
      </SpaceGameInvites>
    </SpaceScreenChromeContext>
  );
}

/**
 * Provides a ready-made chrome value: for stories and tests of a screen
 * that reads {@link useSpaceScreenChrome}, without a live space.
 */
export function SpaceScreenChromeValueProvider(props: {
  readonly value: SpaceScreenChromeValue;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <SpaceScreenChromeContext value={props.value}>
      <SpaceGameInvites>{props.children}</SpaceGameInvites>
    </SpaceScreenChromeContext>
  );
}

export function useSpaceScreenChrome(): SpaceScreenChromeValue {
  const value = useContext(SpaceScreenChromeContext);
  if (value === null) {
    throw new Error(
      'useSpaceScreenChrome must be used within SpaceScreenChromeProvider'
    );
  }
  return value;
}

/**
 * The shell's `notice`: a refused change to the space, and, for a guest,
 * that the host has gone offline. Renders nothing while there is neither.
 */
export function SpaceScreenNotice(): JSX.Element {
  const chrome = useSpaceScreenChrome();
  const live = useContext(SpaceLiveNoticeContext);
  return (
    <>
      <Show when={!live && chrome.hostOffline && !chrome.runsRoom}>
        <SpaceHostOfflineNotice />
      </Show>
      <Show when={live}>
        <SpaceRefusedChangeNotice />
      </Show>
    </>
  );
}
