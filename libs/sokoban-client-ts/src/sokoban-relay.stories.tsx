import { RoomPuzzleStage } from '@libs/game-puzzle-client-ts/content-attempt-story.example';
import {
  ChangeRelay,
  type RelayAction,
  roomRelay,
} from '@libs/sokoban-shared-ts/relay-room';
import { sokobanGameShared } from '@libs/sokoban-shared-ts/sokoban-game';
import { gameRoomFixture } from '@libs/spaces-shared-ts/game-room.example';
import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import { createMemo, createSignal, Show } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import type { RelayProps } from './sokoban-relay-board';
import { useWarehousePuzzles } from './sokoban-room-puzzles';

function RelayView(props: RelayProps) {
  const pack = useWarehousePuzzles(props);
  return <RoomPuzzleStage pack={pack} />;
}

function RelayExample(props: { pair: boolean; controls: RelayProps }) {
  const mode = useLayoutMode();
  const { players, send } = createClients(() => props.pair);
  function viewer(i: number, identity: string) {
    const player = players[i];
    if (!player) return null;
    const run = createMemo(() => roomRelay(player.snapshot()));
    return (
      <StackVertical grow shrink>
        <RelayView
          run={run()}
          identity={identity}
          send={(action) => {
            props.controls.send(action);
            send(identity, action, run().revision);
          }}
          disabled={props.controls.disabled}
          repeat={props.controls.repeat}
          tap={props.controls.tap}
        />
      </StackVertical>
    );
  }

  const clients = () => (
    <>
      {viewer(0, 'alex')}
      <Show when={props.pair}>{viewer(1, 'bea')}</Show>
    </>
  );
  return (
    <Show
      when={mode() === 'wide'}
      fallback={<StackVertical grow>{clients()}</StackVertical>}
    >
      <StackHorizontal grow>{clients()}</StackHorizontal>
    </Show>
  );
}

const meta = {
  id: 'screens-games-sokoban-relay',
  title: 'Screens/Space/Boards/Sokoban/Relay',
  component: RelayView,
  parameters: {
    appRouter: true,
    controls: { exclude: ['identity', 'run', 'send'] },
  },
  args: {
    run: roomRelay({}),
    identity: 'alex',
    send: fn(),
    repeat: true,
    tap: true,
    disabled: false,
  },
  render: (args) => <RelayExample controls={args} pair={false} />,
} satisfies Meta<typeof RelayView>;
export default meta;
export const Together: StoryObj<typeof meta> = {};
export const TwoClients: StoryObj<typeof meta> = {
  render: (args) => <RelayExample controls={args} pair />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    canvas.getAllByRole('button', { name: 'Join' })[0]?.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(canvas.getByRole('button', { name: 'Switch mover' }));
    await expect(canvas.getByText('You · Mover 2')).toBeVisible();
    canvas.getByRole('button', { name: 'Join' }).focus();
    await userEvent.keyboard('{Enter}');
    await expect(
      canvas.getByText('You · Mover 1 · Partner joined')
    ).toBeVisible();
    await expect(
      canvas.getByText('You · Mover 2 · Partner joined')
    ).toBeVisible();
    await expect(
      canvas.queryByRole('button', { name: 'Switch mover' })
    ).toBeNull();
  },
};

function createClients(pair: () => boolean) {
  const room = () => gameRoomFixture(sokobanGameShared, ['alex', 'bea']);
  const host = gameRoomFixture(sokobanGameShared, ['alex', 'bea'], true);
  let serial = 0;
  let state = host.initial;
  const initial = pair()
    ? null
    : host.decide(
        state,
        host.envelope(
          'alex',
          ChangeRelay({ action: { type: 'join', seat: 0 }, revision: 0 }),
          ++serial
        ),
        'alex'
      );
  const opening = initial?.ok ? initial.events : [];
  for (const event of opening) state = host.reduce(state, event);
  const players = [room(), room()].map((device) => {
    let seated = device.initial;
    for (const event of opening)
      seated = device.reduce(seated, structuredClone(event));
    const [snapshot, setSnapshot] = createSignal(seated);
    return { device, snapshot, setSnapshot };
  });
  function send(identity: string, action: RelayAction, revision: number) {
    const result = host.decide(
      state,
      host.envelope(identity, ChangeRelay({ action, revision }), ++serial),
      identity
    );
    if (!result.ok) return;
    for (const event of result.events) {
      state = host.reduce(state, event);
      for (const player of players)
        player.setSnapshot((old) =>
          player.device.reduce(old, structuredClone(event))
        );
    }
  }
  return { players, send };
}
