import { expect, test } from 'bun:test';
import { SpeakingAvatar } from '@platform/ui-client/speaking-avatar';
import { screen } from '@solidjs/testing-library';
import { renderUi } from './render';

const SILENT = () => ({ isLoading: () => false, isSpeaking: () => false });

// regression: companion-mute-badge-covers-face
test("the companion's sound badge covers at most half the head's edge", () => {
  renderUi(() => <SpeakingAvatar message="Your move" speaker={SILENT} />, {
    width: 414,
    height: 714,
  });
  const head = screen.getByRole('button', { name: 'Companion settings' });
  const art = head.querySelector('svg[data-art="robot"]');
  const badge = head.querySelector<HTMLElement>(
    '[data-component="SoundIndicator"]'
  );
  const icon = badge?.querySelector('svg');
  expect(art).not.toBeNull();
  expect(badge).not.toBeNull();
  expect(icon).not.toBeNull();
  const badgeEdge =
    Number(icon?.getAttribute('width')) +
    2 * Number.parseFloat(badge?.style.padding ?? 'NaN');
  expect(badgeEdge).toBeLessThanOrEqual(Number(art?.getAttribute('width')) / 2);
});
