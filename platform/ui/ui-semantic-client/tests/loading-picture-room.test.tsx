import { beforeAll, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import * as illustrations from '@platform/ui-client/illustration';
import { preloadIllustrations } from '@platform/ui-client/illustration-late';
import { ART_STYLE } from '@platform/ui-shared/artwork';
import { Subject } from '../src/semantic-state';

beforeAll(preloadIllustrations);

test('a destination includes its finished picture on the first render', () => {
  const view = renderWithI18n(() => (
    <Subject subject="archive" use="destination" />
  ));
  const picture = view.container.querySelector(
    'svg[data-icon-family="artwork"]'
  );
  expect(picture).toHaveAttribute('data-art', 'file-box');
  expect(picture?.querySelector('path')).toBeTruthy();
  expect(picture).toHaveAttribute('aria-hidden', 'true');
  expect(view.container.querySelector('img, image')).toBeNull();
  view.unmount();
});

test('every catalog illustration inherits the same inline vector treatment', () => {
  const pictures = new Set<string>();
  for (const Art of Object.values(illustrations)) {
    const view = renderWithI18n(() => <Art size={28} />);
    const picture = view.container.querySelector('svg[data-art]');
    expect(picture).toHaveAttribute('viewBox', ART_STYLE.viewBox);
    expect(picture).toHaveAttribute('stroke', ART_STYLE.stroke);
    expect(picture).toHaveAttribute('stroke-width', String(ART_STYLE.weight));
    expect(picture).toHaveAttribute('width', '28');
    expect(picture).toHaveAttribute('height', '28');
    expect(picture).toHaveAttribute('aria-hidden', 'true');
    expect(picture?.querySelector('path, rect, circle')).toBeTruthy();
    expect(
      view.container.querySelector(
        'img, image, filter, linearGradient, radialGradient'
      )
    ).toBeNull();
    if (picture) pictures.add(picture.innerHTML);
    view.unmount();
  }
  expect(pictures.size).toBe(Object.keys(illustrations).length);
  expect(pictures.size).toBeGreaterThanOrEqual(78);
});
