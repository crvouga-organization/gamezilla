import { Region, Section } from '@platform/ui-semantic-client/semantic-section';
import {
  ChangeRelay,
  type RelayAction,
  roomRelay,
} from '@product/sokoban-shared/relay-room';
import { sokobanGameShared } from '@product/sokoban-shared/sokoban-game';
import { gameRoomFixture } from '@product/spaces-shared/game-room.example';
import { createMemo, createSignal, Show } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { RelayView } from './sokoban-relay.example';
import { RelayBoard, type RelayProps } from './sokoban-relay-board';

type Opening = readonly (readonly [string, RelayAction])[];
const alone: Opening = [['alex', { type: 'join', seat: 0 }]];
const right: RelayAction = { type: 'move', direction: 'right' };

function RelayExample(props: {
  pair: boolean;
  controls: RelayProps;
  opening?: Opening;
}) {
  const { players, send } = createClients(
    () => props.opening ?? (props.pair ? [] : alone)
  );
  function viewer(i: number, identity: string) {
    const player = players[i];
    if (!player) return null;
    const run = createMemo(() => roomRelay(player.snapshot()));
    return (
      <Section purpose="body">
        <RelayView
          run={run()}
          identity={identity}
          publish={(rows) => {
            const action = { type: 'publish', rows } as const;
            props.controls.send(action);
            return Promise.resolve(
              send(identity, action, run().revision) ? 'committed' : 'refused'
            );
          }}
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

function createClients(opening: () => Opening) {
  const room = () => gameRoomFixture(sokobanGameShared, ['alex', 'bea']);
  const host = gameRoomFixture(sokobanGameShared, ['alex', 'bea'], true);
  let serial = 0;
  let state = host.initial;
  function decide(identity: string, action: RelayAction, revision: number) {
    const command = ChangeRelay({ action, revision });
    const result = host.decide(
      state,
      host.envelope(identity, command, ++serial),
      identity
    );
    if (!result.ok) return [];
    for (const event of result.events) state = host.reduce(state, event);
    return result.events;
  }
  const played = opening().flatMap(([identity, action]) =>
    decide(identity, action, roomRelay(state).revision)
  );
  const players = [room(), room()].map((device) => {
    let seated = device.initial;
    for (const event of played)
      seated = device.reduce(seated, structuredClone(event));
    const [snapshot, setSnapshot] = createSignal(seated);
    return { device, snapshot, setSnapshot };
  });
  function send(identity: string, action: RelayAction, revision: number) {
    const events = decide(identity, action, revision);
    for (const event of events)
      for (const player of players)
        player.setSnapshot((old) =>
          player.device.reduce(old, structuredClone(event))
        );
    return events.length !== 0;
  }
  return { players, send };
}

/** Both crates are home: the solved line, the companion's cheer and the way on. */
export const Solved: StoryObj<typeof meta> = {
  render: (args) => (
    <RelayExample
      controls={args}
      pair={false}
      opening={[
        ...alone,
        ['alex', right],
        ['alex', right],
        ['alex', right],
        ['alex', { type: 'join', seat: 1 }],
        ['alex', right],
        ['alex', right],
        ['alex', right],
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('Solved in 6 moves · 4 pushes')
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Next puzzle' })
    ).toBeVisible();
  },
};

/** Two people taking turns: one device reads "Your turn", the other waits. */
export const TakingTurns: StoryObj<typeof meta> = {
  render: (args) => (
    <RelayExample
      controls={args}
      pair
      opening={[
        ['alex', { type: 'join', seat: 0 }],
        ['bea', { type: 'join', seat: 1 }],
        ['alex', { type: 'turns' }],
        ['alex', right],
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(/^Partner’s turn · /)).toBeVisible();
    await expect(canvas.getByText(/^Your turn · /)).toBeVisible();
  },
};

/** Someone in the space who has not taken a mover: they watch and can join. */
export const Watching: StoryObj<typeof meta> = {
  render: (args) => (
    <RelayExample
      controls={args}
      pair={false}
      opening={[
        ['bea', { type: 'join', seat: 0 }],
        ['bea', right],
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Watching')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Join' })).toBeVisible();
  },
};

import { shifts } from '@product/sokoban-shared/relay-rules';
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

/** A draft with a robot missing: the reason in a warning, saving held back. */
export const MissingRobot: StoryObj<typeof meta> = {
  render: () => (
    <RelayEditor
      initial={shifts[9].map((row) => row.replace('2', ' '))}
      disabled={false}
      cancel={fn()}
      save={fn()}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Place both robots.')).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Save and play' })
    ).toBeDisabled();
  },
};

/** The rarer pieces, opened: four named groups, the chosen piece in the title. */
export const MorePieces: StoryObj<typeof meta> = {
  render: () => (
    <RelayEditor
      initial={[...shifts[9]]}
      disabled={false}
      cancel={fn()}
      save={fn()}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('relay-more-pieces-toggle')
    );
    await userEvent.click(await canvas.findByRole('radio', { name: 'Key' }));
    await expect(canvas.getByRole('radio', { name: 'Key' })).toBeChecked();
    await expect(canvas.getByText('More pieces · Key')).toBeVisible();
  },
};

/** Leaving with unsaved edits asks first. */
export const DiscardEdits: StoryObj<typeof meta> = {
  render: () => (
    <RelayEditor
      initial={[...shifts[9]]}
      disabled={false}
      cancel={fn()}
      save={fn()}
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByTestId('relay-cell-12'));
    await userEvent.click(page.getByRole('button', { name: 'Cancel' }));
    await expect(await page.findByText('Discard your edits?')).toBeVisible();
  },
};

/** Check solution on a crate stuck in a corner: no solution exists, and Back to editing is the way on. */
export const NoSolution: StoryObj<typeof meta> = {
  render: () =>
    scrollableEditorExample(['#######', '#1   $#', '#2  . #', '#######']),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Check solution' })
    );
    await expect(
      await canvas.findByText('No solution exists for this layout.')
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Back to editing' })
    ).toBeVisible();
  },
};

const TWO_MOVES: Opening = [
  ...alone,
  ['alex', { type: 'turns' }],
  ['alex', right],
  ['alex', { type: 'join', seat: 1 }],
  ['alex', right],
  ['alex', { type: 'join', seat: 0 }],
];

/** Puzzles open mid-game: how the room plays, passing the turn, the checkpoint and Rewind above the list. */
export const RoomControls: StoryObj<typeof meta> = {
  render: (args) => (
    <RelayExample controls={args} pair={false} opening={TWO_MOVES} />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByTestId('room-puzzles'));
    for (const name of ['Play freely', 'Pass turn', 'Set checkpoint', 'Rewind'])
      await expect(await page.findByRole('button', { name })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Restore checkpoint' })
    ).toBeDisabled();
  },
};

/** Rewind: earlier moves step past on a small floor, and Resume here restarts the room from the one shown. */
export const Rewind: StoryObj<typeof meta> = {
  render: (args) => (
    <RelayExample controls={args} pair={false} opening={TWO_MOVES} />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByTestId('room-puzzles'));
    await userEvent.click(await page.findByRole('button', { name: 'Rewind' }));
    await expect(
      await page.findByRole('button', { name: 'Resume here' })
    ).toBeDisabled();
    await userEvent.click(page.getByRole('button', { name: 'First move' }));
    await expect(page.getByText('Move 0 · Pushes 0')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Resume here' })
    ).toBeEnabled();
  },
};
