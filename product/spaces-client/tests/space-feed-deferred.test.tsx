import { expect, test } from 'bun:test';
import {
  SpaceModuleProvider,
  type SpaceRoomModule,
  usePrepareSpaceCommand,
} from '@product/spaces-client/space-module-context';
import { useSpaceFeed } from '@product/spaces-client/use-space-feed';
import { SPACE_ROOM_NAME } from '@product/spaces-client/use-space-room-selector';
import { CounterIncremented } from '@product/spaces-shared/counter';
import { SpaceRenamed } from '@product/spaces-shared/space-log-messages';
import { createSpaceModule } from '@product/spaces-shared/space-module';
import {
  OFFLINE_STATUS,
  readable,
} from '@platform/room-client/room-client';
import {
  type AnyRoomClient,
  RoomClientsProvider,
} from '@platform/room-client/room-clients-context';
import { assertRoomModuleName } from '@platform/room-shared/types';
import { render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

function storedHistory(): AnyRoomClient {
  const fixed = () => () => undefined;
  return {
    state: readable(() => ({}), fixed),
    status: readable(() => OFFLINE_STATUS, fixed),
    roster: readable(() => [], fixed),
    history: readable(
      () => [
        { seq: 1, event: SpaceRenamed({ title: 'Evening' }) },
        { seq: 2, event: CounterIncremented({}) },
      ],
      fixed
    ),
    command: () => {
      throw new Error('Reading the feed must not send a command');
    },
  };
}

test.each(['active', 'stopped'])(
  'a mounted %s space feed projects existing game events when its module arrives',
  (kind) => {
    const [module, setModule] = createSignal<SpaceRoomModule>();
    const client = storedHistory();
    let mounts = 0;
    function Activity() {
      mounts++;
      const items = useSpaceFeed(
        kind === 'stopped' ? client.history.read : undefined
      );
      return (
        <>
          {items()
            .map((item) => item.event.kind)
            .join(',')}
        </>
      );
    }
    const room =
      kind === 'stopped' ? null : new Map([[SPACE_ROOM_NAME, client]]);
    const { container } = render(() => (
      <RoomClientsProvider rooms={room}>
        <SpaceModuleProvider value={module}>
          <Activity />
        </SpaceModuleProvider>
      </RoomClientsProvider>
    ));
    flush();
    expect(container.textContent).toBe('renamed');
    setModule({
      ...createSpaceModule(assertRoomModuleName(SPACE_ROOM_NAME), [], {
        now: () => 0,
        random: () => 0.5,
        authority: false,
      }),
      feedProjectors: [
        () =>
          ({ event }) =>
            CounterIncremented.is(event) ? [{ kind: 'game-started' }] : [],
      ],
    });
    flush();
    expect(container.textContent).toBe('renamed,game-started');
    setModule(undefined);
    flush();
    expect(container.textContent).toBe('renamed');
    expect(mounts).toBe(1);
  }
);

test('a command handler mounted before the games load follows module changes between gestures', () => {
  const [module, setModule] = createSignal<SpaceRoomModule>();
  const command = CounterIncremented({});
  const prepared = SpaceRenamed({ title: 'Updated' });
  const calls: number[] = [];
  let prepare: SpaceRoomModule['prepareLocalCommand'] | undefined;
  function Handler() {
    prepare = usePrepareSpaceCommand();
    return null;
  }
  render(() => (
    <SpaceModuleProvider value={module}>
      <Handler />
    </SpaceModuleProvider>
  ));
  flush();
  expect(prepare?.({}, command, 10)).toBe(command);
  setModule({
    ...createSpaceModule(assertRoomModuleName(SPACE_ROOM_NAME), [], {
      now: () => 0,
      random: () => 0.5,
      authority: false,
    }),
    prepareLocalCommand: (_state, _command, now) => {
      calls.push(now);
      return prepared;
    },
  });
  flush();
  expect(calls).toEqual([]);
  expect(prepare?.({}, command, 20)).toBe(prepared);
  setModule(undefined);
  flush();
  expect(prepare?.({}, command, 30)).toBe(command);
  expect(calls).toEqual([20]);
});
