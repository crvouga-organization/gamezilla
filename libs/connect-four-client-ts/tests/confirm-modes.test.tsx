import { expect, test } from 'bun:test';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { createComponent, createSignal, flush, Loading, Show } from 'solid-js';
import {
  ConnectFourAnalysisBoard,
  connectFourFrame,
} from '../src/connect-four-frame';
import { ConnectFourRematch } from '../src/connect-four-rematch';
import { renderOnDevice, settled } from './render';

const start = 'c4:2:p71:0,1';

async function mountBoard(mode: 'live' | 'analysis') {
  const [position, setPosition] = createSignal(start);
  const [interactive, enable] = createSignal(true);
  const [syncKey, sync] = createSignal(0);
  const sent: string[] = [];
  const props = {
    get position() {
      return position();
    },
    get interactive() {
      return interactive();
    },
    get syncKey() {
      return syncKey();
    },
    viewer: 'white' as const,
    orientation: 'white' as const,
    seats: [],
    committed: [],
    commitment: null,
    hand: null,
    setup: null,
    testId: 'rack',
    onAction: (action: string) => sent.push(action),
  };
  let choose = (kind: string) => view.getByTestId('companion-' + kind).click();
  function PlayBoard() {
    const session = connectFourFrame.createBoard(props);
    choose = (kind) =>
      session
        .actions()
        .find((a) => a.id === kind)
        ?.run();
    return <session.Board />;
  }
  function Board() {
    return (
      <Show when={mode === 'analysis'} fallback={<PlayBoard />}>
        {createComponent(ConnectFourAnalysisBoard, props)}
      </Show>
    );
  }
  const view = renderOnDevice({ confirmDrop: true }, () => (
    <Loading fallback={null}>
      <TaskContext scope="task">
        <Board />
      </TaskContext>
    </Loading>
  ));
  const column = await view.findByTestId('rack-column-1');
  await settled();
  const tap = (kind?: string) => {
    if (kind) choose(kind);
    else column.click();
    flush();
  };
  return { view, column, tap, sent, setPosition, enable, sync };
}

for (const mode of ['live', 'analysis'] as const) {
  test(
    mode + ' forgets a pending pop after switching back and forth',
    async () => {
      const { column, tap, sent, view } = await mountBoard(mode);
      tap('pop');
      expect(column).toHaveAccessibleName(/Choose column 1 to pop/);
      tap();
      expect(column).toHaveAccessibleName(
        /Pop bottom disc from column 1 to confirm/
      );
      tap('drop');
      tap('pop');
      expect(column).toHaveAccessibleName(/Choose column 1 to pop/);
      view.getByTestId('rack-column-2').click();
      tap();
      expect(sent).toEqual([]);
      tap();
      expect(sent).toEqual(['p71:p0']);
    }
  );
}

test('a retry, a board lock and returning to an earlier position all clear the first selection', async () => {
  const { column, tap, sent, setPosition, enable, sync } =
    await mountBoard('analysis');
  tap();
  sync(1);
  flush();
  expect(column).toHaveAccessibleName(/Choose column 1/);
  tap();
  enable(false);
  flush();
  enable(true);
  flush();
  expect(column).toHaveAccessibleName(/Choose column 1/);
  tap();
  setPosition(start + ',0');
  flush();
  setPosition(start);
  flush();
  tap();
  expect(sent).toEqual([]);
  tap();
  expect(sent).toEqual(['p71:0']);
});

test('practice requires a fresh pair of taps after returning to Drop', async () => {
  const time = createHarnessClock();
  const view = renderOnDevice({ confirmDrop: true }, () => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="task">
        <ConnectFourRematch position={start} onExit={() => {}} />
      </TaskContext>
    </ClockProvider>
  ));
  await settled();
  const tap = async (id: string) => {
    view.getByTestId('rematch-' + id).click();
    await settled();
  };
  await tap('board-column-1');
  await tap('pop');
  await tap('pop');
  await tap('board-column-1');
  expect(view.container.textContent).not.toContain('Bot is thinking');
  await tap('board-column-1');
  expect(view.container.textContent).toContain('Bot is thinking');
});
