import { afterEach, expect, test } from 'bun:test';
import { ColdSpacesShell } from '@libs/app-root-client-ts/cold-spaces-shell';
import { createTimerAnimationFramePort } from '@libs/app-root-client-ts/in-memory-client-ports';
import { FreshLandingHome } from '@libs/runtime-client-ts/fresh-landing-home';
import { OpeningHandles as Handles } from '@libs/test-ids-shared-ts/opening-handles';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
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
