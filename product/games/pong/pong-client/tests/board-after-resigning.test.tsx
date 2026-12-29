import { afterEach, expect, test } from 'bun:test';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { PongBoardView } from '@product/pong-client/pong-board-view';
import { pongConfig } from '@product/pong-shared/pong-config';
import { pongPositionCodec } from '@product/pong-shared/pong-game';
import { initialPongState } from '@product/pong-shared/pong-state';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderOnDevice } from './render';

afterEach(cleanup);

const BEFORE_THE_SERVE = pongPositionCodec.encode(
  initialPongState(pongConfig(), () => 0)
);

// regression: pong-counts-down-after-resigning
test('a game that ends before a serve no longer counts down to it', () => {
  const [over, setOver] = createSignal(false);
  renderOnDevice(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <PongBoardView
        position={BEFORE_THE_SERVE}
        orientation="white"
        interactive={false}
        finalPosition={over() ? BEFORE_THE_SERVE : undefined}
        sound={false}
        syncKey={0}
        testId="pong"
        setup={null}
        hand={null}
        committed={[]}
        commitment={null}
        onAction={() => undefined}
      />
    </TaskContext>
  ));
  expect(screen.getByText(/Serve in \d/)).toBeInTheDocument();
  setOver(true);
  flush();
  expect(screen.queryByText(/Serve in \d/)).toBeNull();
});
