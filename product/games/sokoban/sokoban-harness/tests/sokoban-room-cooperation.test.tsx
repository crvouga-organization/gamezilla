import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { RelayView } from '@product/sokoban-client/sokoban-relay.example';
import type { PublishPuzzle } from '@product/sokoban-client/sokoban-relay-editor';
import { preloadRoomPuzzles } from '@product/sokoban-client/sokoban-room-puzzles';
import {
  type RelayAction,
  type RelayRun,
  roomRelay,
} from '@product/sokoban-shared/relay-room';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

async function room(publish: PublishPuzzle = async () => 'refused') {
  await preloadRoomPuzzles();
  const time = createHarnessClock();
  const first = roomRelay({});
  const [run, setRun] = createSignal<RelayRun>({
    ...first,
    revision: 4,
    players: ['alex', 'bea'],
    frame: { ...first.frame, moves: 1 },
    history: [first.frame],
    checkpoint: first.frame,
  });
  const sent: RelayAction[] = [];
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
        <SurfaceStackProvider>
          <RelayView
            run={run()}
            identity="alex"
            publish={publish}
            disabled={false}
            repeat={false}
            tap
            send={(action) => sent.push(action)}
          />
        </SurfaceStackProvider>
      </ThemeProvider>
    </ClockProvider>
  ));
  flush();
  return { sent, run, setRun };
}

function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
  flush();
}

test('a new room revision invalidates a pending shared restart', async () => {
  const { sent, run, setRun } = await room();
  const before = run();
  press('Restart');
  expect(screen.getByText('Restart for everyone?')).toBeVisible();
  press('Keep playing');
  expect(sent).toEqual([]);
  expect(run()).toEqual(before);
  press('Restart');
  setRun({ ...before, revision: before.revision + 1 });
  flush();
  expect(screen.queryByRole('button', { name: 'Restart puzzle' })).toBeNull();
  expect(sent).toEqual([]);
  press('Restart');
  press('Restart puzzle');
  expect(sent).toEqual([{ type: 'reset' }]);
});

async function edit(publish: PublishPuzzle) {
  await room(publish);
  press('Puzzles');
  fireEvent.click(await screen.findByRole('button', { name: 'Edit a copy' }));
  flush();
  const wall = await screen.findByTestId('relay-cell-9');
  fireEvent.click(wall);
  flush();
  expect(wall.getAttribute('aria-label')).toBe('C2 Wall');
  return wall;
}

test('the room editor keeps a refused or unconfirmed draft available to retry', async () => {
  const outcomes = ['refused', 'unknown', 'committed'] as const;
  const sent: string[][] = [];
  const wall = await edit(async (rows) => {
    sent.push(rows);
    return outcomes[sent.length - 1] ?? 'refused';
  });
  for (const notice of [
    /couldn’t save this puzzle/,
    /hasn’t confirmed this save/,
  ]) {
    press('Save and play');
    await Promise.resolve();
    flush();
    expect(screen.getByText(notice)).toBeVisible();
    expect(wall.getAttribute('aria-label')).toBe('C2 Wall');
    expect(screen.getByRole('button', { name: 'Undo edit' })).toBeEnabled();
  }
  press('Save and play');
  await Promise.resolve();
  flush();
  expect(sent).toHaveLength(3);
  expect(sent[1]).toEqual(sent[0]);
  expect(sent[2]).toEqual(sent[0]);
  expect(screen.queryByTestId('relay-draft')).toBeNull();
});

test('a late acknowledgement cannot close an editor containing newer changes', async () => {
  const receipt = Promise.withResolvers<'committed'>();
  await edit(() => receipt.promise);
  press('Save and play');
  expect(screen.getByRole('button', { name: 'Save and play' })).toBeDisabled();
  fireEvent.click(screen.getByTestId('relay-cell-11'));
  flush();
  receipt.resolve('committed');
  await receipt.promise;
  flush();
  expect(screen.getByText(/saved your earlier version/)).toBeVisible();
  expect(screen.getByTestId('relay-cell-11').getAttribute('aria-label')).toBe(
    'E2 Wall'
  );
});

test('leaving a pending save explains what can still publish and stops waiting', async () => {
  const receipt = Promise.withResolvers<'committed'>();
  const signals: AbortSignal[] = [];
  await edit((_rows, signal) => {
    signals.push(signal);
    return receipt.promise;
  });
  press('Save and play');
  press('Cancel');
  expect(screen.getByText(/won’t cancel the save you sent/)).toBeVisible();
  press('Keep editing');
  expect(signals[0]?.aborted).toBe(false);
  press('Cancel');
  press('Discard edits');
  expect(signals[0]?.aborted).toBe(true);
  receipt.resolve('committed');
  await receipt.promise;
  flush();
  expect(screen.queryByTestId('relay-draft')).toBeNull();
});
