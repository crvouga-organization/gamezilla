import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { deliverPartsThrough } from '@platform/async-shared/deferred';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { flush } from 'solid-js';
import { Subject } from '../src/semantic-state';

test('a picture that is still loading is marked and sized as the picture that replaces it', async () => {
  const restore = deliverPartsThrough({ bring: (fetchPart) => fetchPart() });
  try {
    const view = renderWithI18n(() => (
      <Subject subject="archive" use="destination" />
    ));
    const picture = (): Element =>
      present(
        view.container.querySelector('[data-icon-family="artwork"]'),
        'a picture or its placeholder'
      );
    const room = (): readonly (string | null)[] => [
      picture().getAttribute('width'),
      picture().getAttribute('height'),
    ];

    expect(picture().tagName.toLowerCase()).toBe('svg');
    const reserved = room();

    await import('@platform/ui-client/illustration');
    await Promise.resolve();
    await Promise.resolve();
    flush();

    expect(picture().tagName.toLowerCase()).toBe('img');
    expect(room()).toEqual(reserved);
    view.unmount();
  } finally {
    restore();
  }
});
