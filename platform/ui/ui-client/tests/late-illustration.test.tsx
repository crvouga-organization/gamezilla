import { expect, test } from 'bun:test';
import { ArchiveArt } from '@platform/ui-client/illustration';
import {
  lateIllustration,
  preloadIllustrations,
} from '@platform/ui-client/illustration-late';
import { render, waitFor } from '@solidjs/testing-library';

const LateArchive = lateIllustration('ArchiveArt');

test('a late illustration holds its room, then shows the same drawing', async () => {
  const late = render(() => <LateArchive size="lg" />);
  const frame = late.container.querySelector('svg');
  expect(frame?.childElementCount).toBe(0);
  const room = ['width', 'height', 'viewBox', 'class'].map((name) =>
    frame?.getAttribute(name)
  );
  const direct = render(() => <ArchiveArt size="lg" />).container.innerHTML;
  await waitFor(() => expect(late.container.innerHTML).toBe(direct));
  const drawn = late.container.querySelector('svg');
  expect(
    ['width', 'height', 'viewBox', 'class'].map((name) =>
      drawn?.getAttribute(name)
    )
  ).toEqual(room);
});

test('a late illustration is drawn at once when the drawings are here', async () => {
  await preloadIllustrations();
  const late = render(() => <LateArchive size="lg" />);
  expect(late.container.querySelector('svg')).toHaveAttribute('data-art');
});
