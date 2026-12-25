import { afterEach, expect, spyOn, test } from 'bun:test';
import { i18n } from '@lingui/core';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { PongBoard } from '@product/pong-client/pong-board';
import { pongConfig } from '@product/pong-shared/pong-config';
import { pongPositionCodec } from '@product/pong-shared/pong-game';
import { initialPongState } from '@product/pong-shared/pong-state';

import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderOnDevice } from './render';

afterEach(cleanup);

// regression: pong-status-reformatted-every-frame
test('the court status is formatted once per change of its words, not once per frame', () => {
  const config = pongConfig();
  const start = initialPongState(config, () => 0);
  const [position, setPosition] = createSignal(pongPositionCodec.encode(start));
  const view = renderOnDevice(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <PongBoard
        position={position()}
        orientation="white"
        interactive={true}
        sound={false}
        syncKey={0}
        testId="pong"
        setup={null}
        hand={null}
        committed={[]}
        commitment={null}
        onAction={() => {
          throw new Error('Pong cannot emit a discrete move');
        }}
        simulation={{
          paused: false,
          stale: false,
          sides: ['white'],
          onInput: () => {},
          onRelease: () => {},
        }}
      />
    </TaskContext>
  ));
  const format = spyOn(i18n, '_');
  const serves = () =>
    format.mock.calls.filter((call) =>
      JSON.stringify(call).includes('Serve in')
    ).length;
  for (let frame = 1; frame <= 30; frame++)
    setPosition(
      pongPositionCodec.encode({
        ...start,
        paddles: {
          ...start.paddles,
          left: { ...start.paddles.left, y: start.paddles.left.y + frame },
        },
      })
    );
  flush();
  const seconds = Math.ceil(start.countdown / config.tickRate);
  expect(view.getByText(`Serve in ${seconds}`)).toBeDefined();
  expect(serves()).toBeLessThanOrEqual(1);
  setPosition(
    pongPositionCodec.encode({
      ...start,
      countdown: start.countdown - config.tickRate,
    })
  );
  flush();
  expect(view.getByText(`Serve in ${seconds - 1}`)).toBeDefined();
  format.mockRestore();
});
