import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ColdSpacesShell } from '@product/app-root-client/cold-spaces-shell';
import { createTimerAnimationFramePort } from '@product/app-root-client/in-memory-client-ports';
import { FreshLandingHome } from '@product/app-shell-client/fresh-landing-home';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';
import { cleanup, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';

afterEach(cleanup);

const WORDS = '[data-component="EmptyState"]';

async function home(view: () => JSX.Element) {
  renderWithI18n(view);
  const ready = await screen.findByTestId(Handles.spacesListReady);
  const words = [...ready.querySelectorAll(WORDS)].map(
    (part) => part.textContent
  );
  cleanup();
  return words;
}

test('the printed page and the cold start show the same words and no games', async () => {
  const time = createHarnessClock();
  const printed = await home(() => (
    <FreshLandingHome viewport={{ width: 390, height: 844 }} />
  ));
  const cold = await home(() => (
    <ColdSpacesShell
      clock={time.clock}
      timers={time.timers}
      frame={createTimerAnimationFramePort(time.clock, time.timers)}
      onUsable={() => undefined}
      onIntent={() => undefined}
    />
  ));
  expect(printed).toHaveLength(1);
  expect(cold).toEqual(printed);
});
