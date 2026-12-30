// @io-wall-ok environment
import { afterAll, beforeAll } from 'bun:test';
import { isolateGitRepository } from '@platform/fs-server/isolated-git';

export function isolateGitFixtures(): void {
  let restore: (() => void) | undefined;
  beforeAll(() => {
    restore = isolateGitRepository(process.env);
  });
  afterAll(() => restore?.());
}
