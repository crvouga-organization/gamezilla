import {
  ChangeRelay,
  type RelayAction,
  roomRelay,
} from '@libs/sokoban-shared-ts/relay-room';
import { sokobanGameShared } from '@libs/sokoban-shared-ts/sokoban-game';
import { gameRoomFixture } from '@libs/spaces-shared-ts/game-room.example';
import { Region, Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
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

function scrollableEditorExample(rows: readonly string[]) {
  return (
    <Region purpose="workspace">
      <RelayEditor
        initial={[...rows]}
        disabled={false}
        cancel={fn()}
        save={fn()}
      />
    </Region>
  );
}

export const VerifyDelivery: StoryObj<typeof meta> = {
  render: () => scrollableEditorExample(shifts[3]),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const check = canvas.getByRole('button', { name: 'Check solution' });
    const scroller = check.closest('[data-component="ScrollView"]');
    await expect(scroller).toHaveAttribute('tabindex', '0');
    check.scrollIntoView({ block: 'center', behavior: 'instant' });
    await userEvent.click(check);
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
  render: () => scrollableEditorExample(shifts[10]),
};
export const ThroughFreight: StoryObj<typeof meta> = {
  render: () => scrollableEditorExample(shifts[11]),
};
export const CarryInside: StoryObj<typeof meta> = {
  render: () => scrollableEditorExample(shifts[12]),
};
export const LowerTheLift: StoryObj<typeof meta> = {
  render: () => scrollableEditorExample(shifts[13]),
};
export const DoubleHull: StoryObj<typeof meta> = {
  render: () => scrollableEditorExample(shifts[14]),
  play: async ({ canvasElement }) => {
    const board = within(canvasElement).getByTestId('relay-draft');
    const cells = within(board).getAllByRole('button');
    const boxes = cells.map((cell) => cell.getBoundingClientRect());
    await expect(
      Math.min(...boxes.map((b) => Math.min(b.width, b.height)))
    ).toBeGreaterThanOrEqual(24);
    const start = within(board).getByTestId('relay-cell-0');
    start.focus();
    await userEvent.keyboard('{End}');
    await expect(
      within(board).getByTestId(
        'relay-cell-' + String(shifts[14][0].length - 1)
      )
    ).toHaveFocus();
  },
};

export const ClosingTime: StoryObj<typeof meta> = {
  render: () => scrollableEditorExample(shifts[9]),
};
