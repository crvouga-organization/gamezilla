import { afterEach, describe, expect, test } from 'bun:test';
import { SpeechBubble } from '@pkgs/ui-root-client-ts/speech-bubble';
import { cleanup } from '@solidjs/testing-library';
import { renderUi } from './render';

afterEach(cleanup);

describe('SpeechBubble dark-mode adaptation and toggle gutter', () => {
  test('does not force data-theme="light" and omits chevron gutter for short messages', () => {
    const { container } = renderUi(
      () => <SpeechBubble text="Short tip" fixedHeight />,
      { width: 1024, colorScheme: 'dark' }
    );

    const bubble = container.querySelector('[data-component="SpeechBubble"]');
    expect(bubble).not.toBeNull();
    expect(bubble?.getAttribute('data-theme')).toBeNull();
    expect(bubble?.querySelector('.w-6')).toBeNull();
  });
});
