import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { GameTurnPill } from '@platform/game-ui-client/game-turn-pill';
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

test('a phone’s status row strips every pill but the viewer’s', () => {
  expect(stage).toMatch(
    /& \[data-turn-pill\]\[data-emphasis="yours"\] \[data-turn-pill-surface\] \{[^}]*background: var\(--ui-color-tint-subtle\);[^}]*box-shadow: inset 0 0 0 var\(--ui-ring-hairline\) var\(--ui-color-tint\);/
  );
});
