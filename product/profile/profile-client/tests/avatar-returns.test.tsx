import { afterEach, expect, test } from 'bun:test';
import { deliverPartsThrough } from '@platform/async-shared/deferred';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Observation } from '@platform/ui-evidence-client/testing';
import {
  avatarStyleSettled,
  renderAvatarSvg,
} from '@product/profile-client/avatar-style';
import { DEFAULT_STYLE_KEY } from '@product/profile-shared/dicebear-styles';
import { cleanup, render, screen, waitFor } from '@solidjs/testing-library';
import { createMemo, flush } from 'solid-js';

afterEach(cleanup);

const PORTRAIT = { style: DEFAULT_STYLE_KEY, seed: 'alice', options: {} };
const SOME_TURNS = 32;

async function nothingArrives(): Promise<void> {
  for (let turn = 0; turn < SOME_TURNS; turn += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
    flush();
  }
}

function Portrait() {
  const drawn = createMemo(() => renderAvatarSvg(PORTRAIT, 96) !== undefined);
  const settled = createMemo(() => avatarStyleSettled(PORTRAIT.style));
  return (
    <Observation testId="portrait">
      {`${drawn() ? 'drawn' : 'blank'}, ${settled() ? 'settled' : 'waiting'}`}
    </Observation>
  );
}

const portrait = () => screen.getByTestId('portrait').textContent;

// regression: one-lost-download-hid-every-avatar
test('a portrait appears once its style can be downloaded again', async () => {
  const { clock, timers } = createHarnessClock();
  let isOnline = false;
  let asked = 0;
  const goBack = deliverPartsThrough({
    bring: async (fetchPart) => {
      asked += 1;
      if (isOnline) return fetchPart();
      throw new TypeError('Failed to fetch dynamically imported module: x');
    },
  });
  try {
    render(() => (
      <ClockProvider clock={clock} timers={timers}>
        <Portrait />
      </ClockProvider>
    ));
    await nothingArrives();
    expect(portrait()).toBe('blank, settled');
    const askedWhileOffline = asked;
    clock.advance(999);
    await nothingArrives();
    expect(asked).toBe(askedWhileOffline);
    isOnline = true;
    clock.advance(1);
    await waitFor(() => expect(portrait()).toBe('drawn, settled'));
  } finally {
    goBack();
  }
});
