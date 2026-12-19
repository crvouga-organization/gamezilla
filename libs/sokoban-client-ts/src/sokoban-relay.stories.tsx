import {
  ChangeRelay,
  type RelayAction,
  roomRelay,
} from '@libs/sokoban-shared-ts/relay-room';
import { sokobanGameShared } from '@libs/sokoban-shared-ts/sokoban-game';
import { gameRoomFixture } from '@libs/spaces-shared-ts/game-room.example';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { createMemo, createSignal, Show } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { RelayView } from './sokoban-relay.example';
import { RelayBoard, type RelayProps } from './sokoban-relay-board';

function RelayExample(props: { pair: boolean; controls: RelayProps }) {
  const { players, send } = createClients(() => props.pair);
  function viewer(i: number, identity: string) {
    const player = players[i];
    if (!player) return null;
    const run = createMemo(() => roomRelay(player.snapshot()));
    return (
      <Section purpose="body">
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
      </Section>
    );
  }

  const clients = () => (
    <>
      {viewer(0, 'alex')}
      <Show when={props.pair}>{viewer(1, 'bea')}</Show>
    </>
  );
  return <Section purpose="simultaneousSessions">{clients()}</Section>;
}

const meta = {
  id: 'screens-games-sokoban-relay',
  title: 'Screens/Space/Boards/Sokoban/Relay',
  component: RelayBoard,
  parameters: {
    appRouter: true,
    controls: { exclude: ['identity', 'onBlocked', 'run', 'send'] },
  },
  args: {
    run: roomRelay({}),
    identity: 'alex',
    send: fn(),
    onBlocked: fn(),
    repeat: true,
    tap: true,
    disabled: false,
  },
  render: (args) => <RelayExample controls={args} pair={false} />,
} satisfies Meta<typeof RelayBoard>;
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

import { shifts } from '@libs/sokoban-shared-ts/relay-rules';
import { RelayEditor } from './sokoban-relay-editor';
export const VerifyDelivery: StoryObj<typeof meta> = {
  render: () => (
    <RelayEditor
      initial={[...shifts[3]]}
      disabled={false}
      cancel={fn()}
      save={fn()}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Check solution' })
    );
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Show finish' })
    );
    await expect(canvas.getByText(/Move 3 of 3/)).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Back to editing' })
    );
  },
};

export const SignalYard: StoryObj<typeof meta> = {
  render: () => (
    <RelayEditor
      initial={[...shifts[10]]}
      disabled={false}
      cancel={fn()}
      save={fn()}
    />
  ),
};
export const ThroughFreight: StoryObj<typeof meta> = {
  render: () => (
    <RelayEditor
      initial={[...shifts[11]]}
      disabled={false}
      cancel={fn()}
      save={fn()}
    />
  ),
};
export const CarryInside: StoryObj<typeof meta> = {
  render: () => (
    <RelayEditor
      initial={[...shifts[12]]}
      disabled={false}
      cancel={fn()}
      save={fn()}
    />
  ),
};
export const LowerTheLift: StoryObj<typeof meta> = {
  render: () => (
    <RelayEditor
      initial={[...shifts[13]]}
      disabled={false}
      cancel={fn()}
      save={fn()}
    />
  ),
};
export const DoubleHull: StoryObj<typeof meta> = {
  render: () => (
    <RelayEditor
      initial={[...shifts[14]]}
      disabled={false}
      cancel={fn()}
      save={fn()}
    />
  ),
};

export const ClosingTime: StoryObj<typeof meta> = {
  render: () => (
    <RelayEditor
      initial={[...shifts[9]]}
      disabled={false}
      cancel={fn()}
      save={fn()}
    />
  ),
};
