import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { GameTurnPill } from '@product/game-ui-client/game-turn-pill';
import { render } from '@solidjs/testing-library';

const stage = await Bun.file(
  join(
    import.meta.dir,
    '..',
    'src',
    'game-session-layout',
    'game-session-layout.module.css'
  )
).text();

test('the viewer’s turn keeps its pill even on a quiet line, so it has a shape as well as words', () => {
  const mounted = render(() => (
    <GameTurnPill emphasis="yours" look="plain" title="Your turn." />
  ));
  try {
    const surface = mounted.container.querySelector('[data-turn-pill-surface]');
    expect(surface?.classList.contains('bg-tint-subtle')).toBe(true);
  } finally {
    mounted.unmount();
  }
});

test('the board uses a small text label with emphasis for the active player', () => {
  expect(stage).toMatch(
    /\[data-stage-status\] \{\s*font-size: var\(--ui-text-caption-size\);/
  );
  expect(stage).toMatch(
    /\[data-turn-pill-body\] \{[^}]*background: transparent;[^}]*box-shadow: none;/
  );
  expect(stage).toMatch(
    /\[data-emphasis="yours"\] \[data-turn-pill-line\] \{[^}]*font-weight: var\(--ui-font-weight-bold\);/
  );
});
