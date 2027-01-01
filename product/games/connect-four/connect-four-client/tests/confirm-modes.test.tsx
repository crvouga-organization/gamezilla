import { expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { createComponent, createSignal, flush, Loading } from 'solid-js';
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
  const [suggested, suggest] = createSignal<string | null>(null);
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
    get suggested() {
      return suggested();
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
  function Board() {
    if (mode === 'analysis')
      return createComponent(ConnectFourAnalysisBoard, props);
    const session = connectFourFrame.createBoard(props);
    choose = (kind) =>
      session
        .actions()
        .find((a) => a.id === kind)
        ?.run();
    return <session.Board />;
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
  return { view, column, tap, sent, setPosition, enable, sync, suggest };
}

for (const [kind, other, action] of [
  ['pop', 'drop', 'p71:p0'],
  ['drop', 'pop', 'p71:0'],
] as const) {
  test(
    'revealing a live ' +
      kind +
      ' selects only that tool and leaves the move to the player',
    async () => {
      const { view, column, tap, sent, suggest } = await mountBoard('live');
      try {
        tap(other);
        tap();
        expect(column).toHaveAccessibleName(/to confirm/);
        for (const invalid of ['p71:p1', 'p81:p0', '8']) {
          suggest(invalid);
          flush();
          expect(column).toHaveAccessibleName(/to confirm/);
          expect(column.getAttribute('aria-label')).not.toContain('Suggested');
        }
        suggest(action);
        flush();
        const recommendation =
          kind === 'pop'
            ? /^Suggested move\. Choose column 1 to pop/
            : /^Suggested move\. Choose column 1, 1 of 6 occupied/;
        expect(column).toHaveAccessibleName(recommendation);
        tap(other);
        expect(column.getAttribute('aria-label')).not.toContain('Suggested');
        tap(kind);
        expect(column).toHaveAccessibleName(recommendation);
        tap();
        expect(sent).toEqual([]);
        tap();
        expect(sent).toEqual([action]);
      } finally {
        view.unmount();
      }
    }
  );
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
