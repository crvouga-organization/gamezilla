import { afterEach, expect, mock, test } from 'bun:test';
import { SpaceControlSession } from '@product/spaces-client/space-device-control-bar';
import {
  SPACE_HOME_INVITE_TEST_ID,
  SPACE_QUICK_ACTIONS_TEST_ID,
} from '@product/spaces-client/space-home-actions';
import { SpaceHomeScreenView } from '@product/spaces-client/space-home-screen-view';
import {
  type SpaceScreenChromeValue,
  SpaceScreenChromeValueProvider,
} from '@product/spaces-client/space-screen-chrome';
import { SpaceScreenFrame } from '@product/spaces-client/space-screen-frame';
import { GAMES } from '@product/spaces-client/spaces-story.example';
import { Handles } from '@product/test-ids-shared/handles';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SpacePerson as SpaceShellPerson } from '@platform/space-ui-client/visit';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';

afterEach(cleanup);

const noop = (): void => {};

const AVERY: SpaceShellPerson = {
  id: 'avery',
  kind: 'person',
  name: 'avery',
  host: true,
  you: true,
};
const SAM: SpaceShellPerson = { id: 'sam', kind: 'person', name: 'sam' };

type Room = {
  readonly hosts: boolean;
  readonly people: readonly SpaceShellPerson[];
  readonly offline?: boolean;
  readonly spectating?: boolean;
  readonly onShare?: (() => void) | undefined;
};

function chrome(room: Room): SpaceScreenChromeValue {
  return {
    spaceId: 'space-1',
    spaceName: 'Friday game night',
    title: 'Friday game night',
    runsRoom: room.hosts,
    hostName: 'avery',
    presentCount: room.people.length,
    people: room.people,
    hostOffline: false,
    status: 'ready',
    onBack: noop,
    backLabel: undefined,
    onShare: room.onShare,
    onMembers: noop,
    onActivity: noop,
    activity: null,
    onSettings: noop,
    onMinimize: noop,
    onLeave: noop,
    onStop: room.hosts ? noop : undefined,
    onPersonAction: noop,
    personCapabilities: [],
    testIds: { people: Handles.spaceMembersButton },
  };
}

function mount(room: Room): void {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <SpaceControlSession
          runsRoom={room.hosts}
          hostName="avery"
          online
          following={room.spectating === true}
          onTakeControl={noop}
        >
          <SpaceScreenChromeValueProvider value={chrome(room)}>
            <SpaceScreenFrame>
              <SpaceHomeScreenView
                games={GAMES}
                offline={room.offline}
                can={{
                  chooseGame: room.hosts,
                  setUpGame: room.hosts,
                  managePeople: room.hosts,
                }}
                onSelectGame={noop}
              />
            </SpaceScreenFrame>
          </SpaceScreenChromeValueProvider>
        </SpaceControlSession>
      </TaskContext>
    </ClockProvider>
  ));
}

test('a host alone in the space is offered to invite people under the title', () => {
  const onShare = mock();
  mount({ hosts: true, people: [AVERY], onShare });
  expect(screen.getByText('Just you so far.')).toBeTruthy();
  const invite = screen.getByTestId(SPACE_HOME_INVITE_TEST_ID);
  expect(invite.textContent).toContain('Invite people');
  fireEvent.click(invite);
  expect(onShare).toHaveBeenCalledTimes(1);
});

test('the invitation stays out of the shortcuts, which read the same with and without it', () => {
  mount({ hosts: true, people: [AVERY], onShare: noop });
  const withInvite = screen.getByTestId(
    SPACE_QUICK_ACTIONS_TEST_ID
  ).textContent;
  expect(withInvite).not.toContain('Invite people');
  cleanup();
  mount({ hosts: true, people: [AVERY], onShare: noop, offline: true });
  expect(screen.queryByTestId(SPACE_HOME_INVITE_TEST_ID)).toBeNull();
  expect(screen.getByTestId(SPACE_QUICK_ACTIONS_TEST_ID).textContent).toBe(
    withInvite
  );
});

test('nobody is asked to invite once someone else is here, or without a way to share', () => {
  const rooms: readonly Room[] = [
    { hosts: true, people: [AVERY, SAM], onShare: noop },
    { hosts: true, people: [AVERY] },
    { hosts: true, people: [AVERY], onShare: noop, spectating: true },
    { hosts: false, people: [{ ...SAM, you: true }], onShare: noop },
  ];
  for (const room of rooms) {
    mount(room);
    expect(screen.queryByTestId(SPACE_HOME_INVITE_TEST_ID)).toBeNull();
    expect(screen.queryByText('Just you so far.')).toBeNull();
    cleanup();
  }
});

test('a guest reads that only the host starts a game before the games, not after them', () => {
  mount({ hosts: false, people: [AVERY, { ...SAM, you: true }] });
  const note = screen.getByText('Only the host starts a game.');
  const firstTile = screen.getByTestId(Handles.gameMenu(GAMES[0]?.id ?? ''));
  expect(
    note.compareDocumentPosition(firstTile) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
});
