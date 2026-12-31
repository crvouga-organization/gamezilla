import type { Rules } from '../src/agent-config';

export const rules: Rules = {
  allow: (path) =>
    /^(apps|product|platform|docs)\/[\w./-]+\.(tsx?|css|md)$/.test(path) &&
    !path.split('/').some((part) => !part || part.startsWith('.')) &&
    !/^(platform\/build|product\/infrastructure)\//.test(path),
  readable: (path) =>
    /^(apps|product|platform|docs)\/.+\.(tsx?|md|ya?ml|json)$/.test(path),
  needsTest: (path) => /\.tsx?$/.test(path),
  isTest: (path) => /\.test\.tsx?$/.test(path),
  testFile: '.test.ts',
  guideFile: 'GUIDE.md',
  findExample: 'example',
  runExample: 'run-tests path/to/a.test.ts',
  checks: 'the checks',
  scope: 'You may edit source files.',
  conventions: 'Keep functions short.',
};
