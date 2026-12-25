import { expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { WORD_TILES_RULES } from '@product/word-tiles-shared/word-tiles-rules';
import { Loading } from 'solid-js';
import { wordTilesGameClient } from '../src/word-tiles-game-client';

const PRIVATE_RACKS = 'Racks stay private to their players.';

async function watchedBoard(replay: boolean) {
  const plays = ['play:g8C.h8A.i8T'];
  const Board = wordTilesGameClient.presentation.Board;
  const { clock, timers } = createHarnessClock();
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <IdProvider createId={() => 'id'} random={() => 0.5}>
        <TaskContext>
          <Loading fallback={null}>
            <Board
              position={WORD_TILES_RULES[2].replay(plays, plays.length)}
              replay={replay}
              lastAction={plays[0] ?? null}
              orientation="white"
              interactive={false}
              syncKey={0}
              testId="wt"
              setup={null}
              hand={null}
              committed={[]}
              commitment={null}
              onAction={() => undefined}
            />
          </Loading>
        </TaskContext>
      </IdProvider>
    </ClockProvider>
  ));
  await view.findByTestId('wt-cell-h8');
  return view;
}

test('a live game says why a watcher sees no racks; a replay has none to keep private', async () => {
  const live = await watchedBoard(false);
  expect(live.queryByText(PRIVATE_RACKS)).not.toBeNull();
  live.unmount();
  const replay = await watchedBoard(true);
  expect(replay.queryByText(PRIVATE_RACKS)).toBeNull();
  replay.unmount();
});
