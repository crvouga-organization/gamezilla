import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';

const source = (file: string): string =>
  readFileSync(
    join(
      findWorkspaceRoot(import.meta.dirname),
      'product/play/game-ui-client/src',
      file
    ),
    'utf8'
  );

// regression: board-measure-mismatch
test('puzzle and live boards have a single owner for column sizing', () => {
  expect(source('puzzle-screen/index.tsx')).toContain('<FixedGameSession');
  expect(source('puzzle-screen/puzzle-screen.module.css')).not.toContain(
    'grid-template-columns'
  );
  expect(
    source('game-session-layout/side-rail.module.css').replace(/\s+/g, '')
  ).toContain(
    'grid-template-columns:minmax(0,1fr)var(--game-side-width,clamp(16rem,32cqi,var(--ui-max-width-panel)));'
  );
});
