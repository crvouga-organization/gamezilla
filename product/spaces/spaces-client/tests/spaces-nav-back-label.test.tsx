import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { Observation } from '@platform/ui-evidence-client/testing';
import {
  DefineBackButton,
  GameChoicesName,
  SpacesNavProvider,
  useGameChoicesName,
  useSpacesNavBackLabel,
  useSpacesNavPlace,
} from '@product/spaces-client/spaces-nav-context';
import { cleanup } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush, Show } from 'solid-js';

afterEach(cleanup);

function OpenedScreen(): JSX.Element {
  const choices = useGameChoicesName();
  return <DefineBackButton onPress={() => undefined} label={choices()} />;
}

function BackLabel(): JSX.Element {
  const label = useSpacesNavBackLabel();
  return (
    <Observation testId="back-label" subject="result">
      {label() ?? 'Back'}
    </Observation>
  );
}

// regression: game-screens-back-unnamed
test('a screen opened from a game’s choices names them on Back; the choices name the games', () => {
  const [opened, setOpened] = createSignal(true);
  const view = renderWithI18n(() => (
    <SpacesNavProvider>
      <GameChoicesName name="Connect Four">
        <Show
          when={opened()}
          fallback={
            <DefineBackButton onPress={() => undefined} label="Games" />
          }
        >
          <OpenedScreen />
        </Show>
      </GameChoicesName>
      <BackLabel />
    </SpacesNavProvider>
  ));
  expect(view.getByTestId('back-label').textContent).toBe('Connect Four');
  setOpened(false);
  flush();
  expect(view.getByTestId('back-label').textContent).toBe('Games');
});

test('outside a game’s choices a Back stays unnamed', () => {
  const view = renderWithI18n(() => (
    <SpacesNavProvider>
      <OpenedScreen />
      <BackLabel />
    </SpacesNavProvider>
  ));
  expect(view.getByTestId('back-label').textContent).toBe('Back');
});

function Place(): JSX.Element {
  const place = useSpacesNavPlace();
  return (
    <Observation testId="place" subject="result">
      {place() ?? 'none'}
    </Observation>
  );
}

test('the selected game names itself to the bar while its screens show', () => {
  const [chosen, setChosen] = createSignal(true);
  const view = renderWithI18n(() => (
    <SpacesNavProvider>
      <Show when={chosen()}>
        <GameChoicesName name="Chess">
          <OpenedScreen />
        </GameChoicesName>
      </Show>
      <Place />
    </SpacesNavProvider>
  ));
  expect(view.getByTestId('place').textContent).toBe('Chess');
  setChosen(false);
  flush();
  expect(view.getByTestId('place').textContent).toBe('none');
});
