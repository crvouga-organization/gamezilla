import { expect, test } from 'bun:test';
import { SpaceShell } from '@pkgs/space-ui-client-ts/space-shell';
import { SurfaceStackProvider } from '@pkgs/ui-root-client-ts/surface-stack';
import { screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderUi } from './render';

function renderShell(spaceName: string): void {
  renderUi(() => (
    <SurfaceStackProvider>
      <SpaceShell
        spaceName={spaceName}
        title="Choose game"
        onBack={() => {}}
        onMembers={() => {}}
        onMinimize={() => {}}
        testIds={{ title: 'title', name: 'name' }}
      >
        <div />
      </SpaceShell>
    </SurfaceStackProvider>
  ));
}

// regression: space-name-not-shown-in-space
test('the top bar names the screen and its space', () => {
  renderShell('Friday puzzles');
  expect(screen.getByTestId('title').textContent).toBe('Choose game');
  expect(screen.getByTestId('name').textContent).toBe('Friday puzzles');
});

test('a space whose name is still unknown shows only the screen title', () => {
  renderShell('');
  expect(screen.queryByTestId('name')).toBeNull();
});

test('renaming a space on a phone replaces the settings icon node instead of shifting it beside the wider name', () => {
  const [name, setName] = createSignal("Alice's space");
  renderUi(
    () => (
      <SurfaceStackProvider>
        <SpaceShell
          spaceName={name()}
          title="Quoridor"
          onBack={() => {}}
          onSettings={() => {}}
          onMembers={() => {}}
          onMinimize={() => {}}
          testIds={{ settings: 'space-settings' }}
        >
          <div />
        </SpaceShell>
      </SurfaceStackProvider>
    ),
    { width: 390, height: 757 }
  );
  const button = screen.getByTestId('space-settings');
  const firstSvg = button.querySelector('svg');
  expect(firstSvg).not.toBeNull();

  setName('Quoridor club');
  flush();

  expect(screen.getByTestId('space-settings')).toBe(button);
  const nextSvg = button.querySelector('svg');
  expect(nextSvg).not.toBeNull();
  expect(nextSvg).not.toBe(firstSvg);
});

test('a loading space name omits the settings icon until the name resolves so it never shifts beside the fallback label', () => {
  const [name, setName] = createSignal('');
  renderUi(
    () => (
      <SurfaceStackProvider>
        <SpaceShell
          spaceName={name()}
          title="Quoridor"
          onBack={() => {}}
          onSettings={() => {}}
          onMembers={() => {}}
          onMinimize={() => {}}
          testIds={{ settings: 'space-settings' }}
        >
          <div />
        </SpaceShell>
      </SurfaceStackProvider>
    ),
    { width: 390, height: 757 }
  );
  const button = screen.getByTestId('space-settings');
  expect(button.querySelector('svg')).toBeNull();

  setName('Space');
  flush();

  expect(screen.getByTestId('space-settings')).toBe(button);
  expect(button.querySelector('svg')).not.toBeNull();
});
