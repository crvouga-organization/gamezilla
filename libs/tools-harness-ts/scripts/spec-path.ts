import { isSpecPath } from '@pkgs/conformance-shared-ts/spec-paths';

export function isSpecFile(path: string): boolean {
  return path.endsWith('.feature') || isSpecPath(path);
}
