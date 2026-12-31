import { expect, test } from 'bun:test';
import { governanceErrors } from './pr-governance';

test('a missing deployment workflow fails closed independently of who made the change', () => {
  const errors = governanceErrors(
    ['.github/workflows/deploy-web.yml', 'bun.lock'],
    new Map(),
    import.meta.dirname
  );
  expect(errors).toHaveLength(1);
  expect(errors[0]).toContain('.github/workflows/deploy-web.yml');
});

test('unrelated source edits leave governance intact', () => {
  expect(
    governanceErrors(
      [
        'product/play/chess-client/src/board.ts',
        'product/app-shell/specs/settings.feature',
      ],
      new Map(),
      import.meta.dirname
    )
  ).toEqual([]);
});
