import { describe, expect, it } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { RoomClientsProvider } from '@platform/room-client/room-clients-context';
import type { RoomCommandPayload } from '@platform/room-shared/types';
import { SampleAction } from '@platform/ui-evidence-client/testing';
import type { SpaceOpenRoomEntry } from '@product/spaces-client/space-open-rooms-store';
import {
  SpaceOpenRoomsStoreProvider,
  useSpaceOpenRoomEntry,
  useSpaceOpenRooms,
  useSpaceOpenRoomsRegistry,
} from '@product/spaces-client/space-open-rooms-store';
import { SpaceRoomProvider } from '@product/spaces-client/space-room-context';
import {
  SPACE_ROOM_NAME,
  useSpaceRoomCommand,
} from '@product/spaces-client/use-space-room-selector';
import { render, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect } from 'solid-js';
import { openSpaceRoom } from './open-space-room';

async function stubEntry(
  clientId: string,
  dispatch: (payload: RoomCommandPayload) => void = () => undefined,
  isCurrent: () => boolean = () => true
): Promise<SpaceOpenRoomEntry> {
  return {
    clientId,
    admitted: true,
    isCurrent,
    room: await openSpaceRoom(clientId, {
      command: (payload) => {
        dispatch(payload);
        return {
          id: 'stub',
          error: null,
          wait: async () => ({ kind: 'committed', entries: [], throughSeq: 0 }),
        };
      },
    }),
  };
}

function EntryProbe(props: {
  readonly spaceId: string;
  readonly onEntry: (entry: SpaceOpenRoomEntry | null) => void;
}): JSX.Element {
  const entry = useSpaceOpenRoomEntry(() => props.spaceId);
  createEffect(
    () => ({ entry: entry(), onEntry: props.onEntry }),
    (now) => now.onEntry(now.entry)
  );
  return null;
}

function CommitButton(props: {
  readonly spaceId: string;
  readonly entry: SpaceOpenRoomEntry;
  readonly testId?: string;
}): JSX.Element {
  const setEntry = useSpaceOpenRoomsRegistry();
  return (
    <SampleAction
      testId={props.testId ?? 'commit'}
      run={() => setEntry(props.spaceId, props.entry)}
    >
      commit
    </SampleAction>
  );
}

function DispatchProbe(props: { readonly spaceId: string }): JSX.Element {
  const { dispatch } = useSpaceOpenRooms();
  return (
    <SampleAction
      testId="dispatch"
      run={() => {
        const payload: RoomCommandPayload = {
          type: asKeyword('team-cmd/select-game'),
          payload: { game: 'race' },
        };
        dispatch(props.spaceId, payload);
      }}
    >
      dispatch
    </SampleAction>
  );
}

function mount(node: () => JSX.Element): () => void {
  const view = render(node);
  return () => view.unmount();
}

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

async function reRendersEntryAfterRegistryCommit(): Promise<void> {
  const seen: Array<SpaceOpenRoomEntry | null> = [];
  const entry = await stubEntry('client-1');

  const unmount = mount(() => (
    <SpaceOpenRoomsStoreProvider>
      <EntryProbe
        spaceId="space-1"
        onEntry={(e) => {
          seen.push(e);
        }}
      />
      <CommitButton spaceId="space-1" entry={entry} />
    </SpaceOpenRoomsStoreProvider>
  ));
  await flush();

  expect(seen.at(-1)).toBeNull();

  screen.getByTestId('commit').click();
  await flush();

  expect(seen.at(-1)).toBe(entry);
  expect(seen.at(-1)?.clientId).toBe('client-1');

  unmount();
}

async function buffersDispatchUntilCommit(): Promise<void> {
  const dispatched: RoomCommandPayload[] = [];
  let roomDispatchCount = 0;
  const entry = await stubEntry('client-2', (p) => {
    roomDispatchCount += 1;
    dispatched.push(p);
  });

  const unmount = mount(() => (
    <SpaceOpenRoomsStoreProvider>
      <DispatchProbe spaceId="space-2" />
      <CommitButton spaceId="space-2" entry={entry} />
    </SpaceOpenRoomsStoreProvider>
  ));

  screen.getByTestId('dispatch').click();
  expect(roomDispatchCount).toBe(0);

  screen.getByTestId('commit').click();
  expect(roomDispatchCount).toBe(1);
  expect(dispatched[0]?.payload).toEqual({ game: 'race' });

  unmount();
}

async function holdsCommandForReplacementRoom(): Promise<void> {
  const toClosing: RoomCommandPayload[] = [];
  const toReplacement: RoomCommandPayload[] = [];
  let closing = false;
  const first = await stubEntry(
    'client-3',
    (p) => toClosing.push(p),
    () => !closing
  );
  const replacement = await stubEntry('client-3', (p) => toReplacement.push(p));

  const unmount = mount(() => (
    <SpaceOpenRoomsStoreProvider>
      <DispatchProbe spaceId="space-3" />
      <CommitButton spaceId="space-3" entry={first} />
      <CommitButton spaceId="space-3" entry={replacement} testId="replace" />
    </SpaceOpenRoomsStoreProvider>
  ));

  screen.getByTestId('commit').click();
  closing = true;
  screen.getByTestId('dispatch').click();
  expect(toClosing).toEqual([]);
  expect(toReplacement).toEqual([]);

  screen.getByTestId('replace').click();
  expect(toClosing).toEqual([]);
  expect(toReplacement.map((p) => p.payload)).toEqual([{ game: 'race' }]);

  unmount();
}

async function receivesOnlyActiveRoomCommands() {
  const toNamed: RoomCommandPayload[] = [];
  const toSpace: RoomCommandPayload[] = [];
  let current = true;
  const named = await stubEntry('named', (p) => toNamed.push(p));
  const space = await stubEntry(
    'active',
    (p) => toSpace.push(p),
    () => current
  );
  const receipts: ReturnType<ReturnType<typeof useSpaceRoomCommand>>[] = [];
  const payload = {
    type: asKeyword('team-cmd/select-game'),
    payload: { game: 'race' },
  };
  function Send(props: { id: string }) {
    const command = useSpaceRoomCommand();
    return (
      <SampleAction
        testId={props.id}
        run={() => receipts.push(command(payload))}
      >
        Send
      </SampleAction>
    );
  }
  const unmount = mount(() => (
    <SpaceOpenRoomsStoreProvider>
      <RoomClientsProvider rooms={new Map([[SPACE_ROOM_NAME, named.room]])}>
        <Send id="named" />
        <SpaceRoomProvider spaceId="space-4">
          <Send id="active" />
        </SpaceRoomProvider>
      </RoomClientsProvider>
      <CommitButton spaceId="space-4" entry={space} />
    </SpaceOpenRoomsStoreProvider>
  ));
  try {
    screen.getByTestId('named').click();
    screen.getByTestId('active').click();
    screen.getByTestId('commit').click();
    await flush();
    expect(toSpace).toEqual([]);
    screen.getByTestId('active').click();
    current = false;
    screen.getByTestId('active').click();
    expect(toNamed).toEqual([payload]);
    expect(toSpace).toEqual([payload]);
    expect(receipts.map((receipt) => receipt?.id)).toEqual([
      'stub',
      undefined,
      'stub',
      undefined,
    ]);
    for (const receipt of [receipts[0], receipts[2]])
      expect((await receipt?.wait())?.kind).toBe('committed');
  } finally {
    unmount();
  }
}

describe('SpaceOpenRoomsStoreProvider entries notify', () => {
  it(
    'returns receipts for named and active rooms and never queues a missing or stale request',
    receivesOnlyActiveRoomCommands
  );
  it(
    're-renders useSpaceOpenRoomEntry after registry commit',
    reRendersEntryAfterRegistryCommit
  );
  it(
    'buffers dispatch until commit then flushes to the room',
    buffersDispatchUntilCommit
  );
  // regression: space-command-lost-to-replaced-room
  it(
    'holds a command issued while the room is being replaced for the replacement',
    holdsCommandForReplacementRoom
  );
});
