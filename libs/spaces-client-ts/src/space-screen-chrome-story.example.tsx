import { Handles } from '@libs/test-ids-shared-ts/handles';
import {
  type SpaceStoryViewpoint,
  spaceStoryViewpoint,
  spaceStoryViewpointId,
} from '@pkgs/space-ui-client-ts/testing/examples/space-story-viewpoint';
import type {
  SpacePresencePerson,
  SpacePerson as SpaceShellPerson,
  SpaceUpdate,
} from '@pkgs/space-ui-client-ts/visit';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { fn } from 'storybook/test';
import { LeaveSpaceConfirmModal } from './leave-space-confirm-modal';
import { SpaceControlSession } from './space-device-control-bar';
import { PeopleExample } from './space-management.example';
import type { SpaceMemberRow } from './space-member-roster-view';
import {
  type SpaceDetailStatus,
  type SpaceScreenChromeValue,
  SpaceScreenChromeValueProvider,
} from './space-screen-chrome';
import { SpaceScreenFrame } from './space-screen-frame';
import {
  AVERY,
  HOSTED_SPACE,
  JORDAN,
  MEMBERS,
  MORGAN,
} from './spaces-story.example';
import { StopSpaceConfirmModal } from './stop-space-confirm-modal';

function toPresentPeople(
  people: readonly SpaceShellPerson[]
): readonly SpacePresencePerson[] {
  return people.map((person) => ({
    id: person.id,
    name: person.name,
    you: person.you,
    host: person.host,
    active: person.status !== 'away',
  }));
}

export const STORY_SPACE_CHROME: SpaceScreenChromeValue = {
  spaceId: HOSTED_SPACE.spaceId,
  spaceName: HOSTED_SPACE.title,
  title: 'Chess',
  runsRoom: true,
  hostName: AVERY.name,
  people: [
    { id: AVERY.id, kind: 'person', name: AVERY.name, host: true, you: true },
    { id: JORDAN.id, kind: 'person', name: JORDAN.name },
    { id: MORGAN.id, kind: 'person', name: MORGAN.name, status: 'away' },
  ],
  presentCount: 3,
  hostOffline: false,
  status: 'ready',
  onBack: fn(),
  backLabel: undefined,
  onShare: fn(),
  onMembers: fn(),
  onActivity: fn(),
  activity: null,
  onSettings: fn(),
  onMinimize: fn(),
  onLeave: fn(),
  onStop: fn(),
  onPersonAction: fn(),
  personCapabilities: [],
  testIds: {
    back: Handles.spaceBackToSpaces,
    title: Handles.spaceTitle,
    people: Handles.spaceMembersButton,
    activity: Handles.spaceActivityButton,
    settings: Handles.spaceSettings,
    minimize: Handles.spaceClose,
    name: Handles.spaceName,
    leave: Handles.spaceLeave,
    stop: Handles.spaceStop,
  },
};

type StoryFrameProps = {
  readonly viewpoint?: SpaceStoryViewpoint | undefined;
  readonly controllerAbsent?: boolean | undefined;
  readonly spaceName?: string | undefined;
  readonly title?: string | undefined;
  readonly onMinimize?: (() => void) | undefined;
  readonly people?: readonly SpaceShellPerson[] | undefined;
  readonly hostOffline?: boolean | undefined;
  readonly status?: SpaceDetailStatus | undefined;
  readonly activity?: SpaceUpdate | null | undefined;
  readonly children: JSX.Element;
};

const HOST_VIEWPOINT = spaceStoryViewpoint('host');

export type StoryViewpoint = SpaceStoryViewpoint;

export function storyViewpointOf(global: unknown): StoryViewpoint {
  return spaceStoryViewpoint(spaceStoryViewpointId(global));
}

function frameViewpoint(frame: StoryFrameProps): SpaceStoryViewpoint {
  return frame.viewpoint ?? HOST_VIEWPOINT;
}

function storyDisconnected(viewpoint: SpaceStoryViewpoint): boolean {
  return !viewpoint.online || viewpoint.hostOffline;
}

export function storyViewerPeople(
  viewpoint: SpaceStoryViewpoint
): readonly SpaceShellPerson[] {
  const you = viewpoint.seat === 'guest' ? JORDAN.id : AVERY.id;
  return STORY_SPACE_CHROME.people.map((person) => ({
    ...person,
    you: person.id === you,
  }));
}

function storyDevices(
  props: StoryFrameProps,
  here: boolean,
  following: boolean
): SpaceMemberRow['devices'] {
  const viewpoint = frameViewpoint(props);
  if (storyDisconnected(viewpoint)) return null;
  if (!here) return { here, count: 1, controller: 'other' };
  return {
    here,
    count: viewpoint.multipleDevices ? 2 : 1,
    controller: props.controllerAbsent
      ? 'absent'
      : following
        ? 'other'
        : 'here',
  };
}

function storyMembers(
  props: StoryFrameProps,
  following: boolean
): SpaceMemberRow[] {
  const viewpoint = frameViewpoint(props);
  if (storyDisconnected(viewpoint) && viewpoint.seat === 'guest') return [];
  const people = props.people ?? storyViewerPeople(viewpoint);
  return people.flatMap((person): SpaceMemberRow[] => {
    const member = MEMBERS.find((row) => row.actor.id === person.id);
    if (!member) return [];
    const here = !!person.you;
    const host = !!person.host;
    return [
      {
        ...member,
        isYou: here,
        isHost: host,
        devices: storyDevices(props, here, following),
      },
    ];
  });
}

export function storyViewerMembers(
  viewpoint: SpaceStoryViewpoint
): SpaceMemberRow[] {
  return storyMembers({ viewpoint, children: null }, viewpoint.following);
}

function StoryEndConfirm(props: {
  readonly ending: 'leave' | 'stop' | null;
  readonly spaceName: string;
  readonly onClose: () => void;
}): JSX.Element {
  return (
    <>
      <LeaveSpaceConfirmModal
        visible={props.ending === 'leave'}
        onClose={props.onClose}
        operation={() => Promise.resolve()}
        spaceName={props.spaceName}
      />
      <StopSpaceConfirmModal
        visible={props.ending === 'stop'}
        onClose={props.onClose}
        operation={() => Promise.resolve()}
        spaceName={props.spaceName}
      />
    </>
  );
}

function storyChromeValue(
  props: StoryFrameProps,
  viewpoint: () => SpaceStoryViewpoint,
  setPeopleOpen: (open: boolean) => void,
  setEnding: (ending: 'leave' | 'stop' | null) => void
): SpaceScreenChromeValue {
  const guest = () => viewpoint().seat === 'guest';
  return {
    ...STORY_SPACE_CHROME,
    onMembers: () => {
      STORY_SPACE_CHROME.onMembers();
      setPeopleOpen(true);
    },
    onLeave: () => {
      STORY_SPACE_CHROME.onLeave?.();
      setEnding('leave');
    },
    onStop: () => {
      STORY_SPACE_CHROME.onStop?.();
      setEnding('stop');
    },
    ...(guest() ? { runsRoom: false, onStop: undefined } : {}),
    get spaceName() {
      return props.spaceName ?? STORY_SPACE_CHROME.spaceName;
    },
    get title() {
      return props.title ?? STORY_SPACE_CHROME.title;
    },
    get onMinimize() {
      return props.onMinimize ?? STORY_SPACE_CHROME.onMinimize;
    },
    get presentPeople() {
      return toPresentPeople(props.people ?? storyViewerPeople(viewpoint()));
    },
    get people() {
      return props.people ?? storyViewerPeople(viewpoint());
    },
    get presentCount() {
      return (props.people ?? storyViewerPeople(viewpoint())).length;
    },
    get hostOffline() {
      return props.hostOffline ?? STORY_SPACE_CHROME.hostOffline;
    },
    get status() {
      return props.status ?? STORY_SPACE_CHROME.status;
    },
    get activity() {
      return props.activity ?? STORY_SPACE_CHROME.activity;
    },
  };
}

export function StorySpaceFrame(props: StoryFrameProps): JSX.Element {
  const session = useSpaceSessionStatus();
  const [peopleOpen, setPeopleOpen] = createSignal(false);
  const [ending, setEnding] = createSignal<'leave' | 'stop' | null>(null);
  const viewpoint = () => frameViewpoint(props);
  const guest = () => viewpoint().seat === 'guest';
  const value = storyChromeValue(props, viewpoint, setPeopleOpen, setEnding);
  return (
    <SpaceScreenChromeValueProvider value={value}>
      <SpaceScreenFrame>{props.children}</SpaceScreenFrame>
      <Show when={peopleOpen()}>
        <PeopleExample
          guest={guest()}
          presenceOnly={!!session?.readOnly}
          members={storyMembers(props, !!session?.following)}
          onRemove={fn()}
          onShare={fn()}
          onClose={() => setPeopleOpen(false)}
        />
      </Show>
      <StoryEndConfirm
        ending={ending()}
        spaceName={value.spaceName}
        onClose={() => setEnding(null)}
      />
    </SpaceScreenChromeValueProvider>
  );
}

export function StorySpaceSession(props: {
  readonly viewpoint: SpaceStoryViewpoint;
  readonly children: JSX.Element;
}): JSX.Element {
  const [claimed, setClaimed] = createSignal(false);
  return (
    <SpaceControlSession
      runsRoom={props.viewpoint.runsRoom}
      hostName={AVERY.name}
      online={props.viewpoint.online}
      following={props.viewpoint.following && !claimed()}
      hostOffline={props.viewpoint.hostOffline}
      onTakeControl={() => setClaimed(true)}
    >
      {props.children}
    </SpaceControlSession>
  );
}

export function StorySpaceViewpoint(
  props: StoryFrameProps & { readonly viewpoint: SpaceStoryViewpoint }
): JSX.Element {
  return (
    <StorySpaceSession viewpoint={props.viewpoint}>
      <StorySpaceFrame
        viewpoint={props.viewpoint}
        controllerAbsent={props.controllerAbsent}
        spaceName={props.spaceName}
        title={props.title}
        onMinimize={props.onMinimize}
        people={props.people}
        hostOffline={props.hostOffline}
        status={props.status}
        activity={props.activity}
        children={props.children}
      />
    </StorySpaceSession>
  );
}
