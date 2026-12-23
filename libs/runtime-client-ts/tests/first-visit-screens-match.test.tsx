import { afterEach, expect, test } from 'bun:test';
import { ColdSpacesShell } from '@libs/app-root-client-ts/cold-spaces-shell';
import { createTimerAnimationFramePort } from '@libs/app-root-client-ts/in-memory-client-ports';
import { QuickPlayShelfView } from '@libs/quick-play-client-ts/quick-play-shelf-view';
import { FreshLandingHome } from '@libs/runtime-client-ts/fresh-landing-home';
import { QuickPlayGames } from '@libs/runtime-client-ts/quick-play-games';
import { OpeningHandles as Handles } from '@libs/test-ids-shared-ts/opening-handles';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';

afterEach(cleanup);

const GAMES_AND_WORDS =
  '[data-component="PlayShelf"], [data-game], [data-component="EmptyState"]';
const GENERATED_ID = /\bcl-\d+\b/g;

async function home(view: () => JSX.Element) {
  renderWithI18n(view);
  const ready = await screen.findByTestId(Handles.spacesListReady);
  await screen.findByTestId(Handles.quickPlay('chess'));
  const board = await waitFor(() =>
    present(
      screen.getByTestId(Handles.quickPlay('chess')).querySelector('svg'),
      'the chess board'
    )
  );
  const inOrder = [...ready.querySelectorAll(GAMES_AND_WORDS)].map((part) => ({
    part: part.getAttribute('data-component') ?? part.getAttribute('data-game'),
    words: part.textContent,
  }));
  const art = board.outerHTML.replaceAll(GENERATED_ID, 'id');
  cleanup();
  return { inOrder, art };
}

test('the printed page and the cold start show the same games, art and words', async () => {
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
      play={() => (
        <QuickPlayGames>
          <QuickPlayShelfView onPlay={() => undefined} />
        </QuickPlayGames>
      )}
    />
  ));
  expect(printed.inOrder).toHaveLength(12);
  expect(cold).toEqual(printed);
});
