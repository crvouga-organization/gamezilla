import { expect, test } from 'bun:test';
import { MenuRow } from '@platform/ui-client/menu-row';
import { Pressable } from '@platform/ui-client/pressable';
import type { UiCue } from '@platform/ui-client/theme-context';
import { UiCueProvider } from '@platform/ui-client/theme-context';
import { fireEvent, screen } from '@solidjs/testing-library';
import { renderUi } from './render';

const noop = (): void => {};

function recordingPort(): {
  readonly cues: UiCue[];
  readonly port: (cue: UiCue) => void;
} {
  const cues: UiCue[] = [];
  return { cues, port: (cue) => cues.push(cue) };
}

// regression: navigation-links-use-action-cue
test('a linked card and menu row both play the navigation cue', () => {
  const heard = recordingPort();
  renderUi(() => (
    <UiCueProvider value={heard.port}>
      <Pressable href="/games" onPress={noop}>
        {'Games'}
      </Pressable>
      <MenuRow title="Profile" href="/me" onClick={noop} />
    </UiCueProvider>
  ));
  fireEvent.click(screen.getByRole('link', { name: 'Games' }));
  fireEvent.click(screen.getByRole('link', { name: 'Profile' }));
  expect(heard.cues).toEqual(['forward', 'forward']);
});
