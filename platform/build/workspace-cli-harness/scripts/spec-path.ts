import { isSpecPath } from '@platform/conformance-shared/spec-paths';

export function isSpecFile(path: string): boolean {
  return path.endsWith('.feature') || isSpecPath(path);
}
