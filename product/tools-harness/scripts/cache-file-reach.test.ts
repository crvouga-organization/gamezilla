import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  buildImportGraph,
  fileReach,
  fileReachWithin,
} from './cache-file-reach';

function graph(files: Record<string, string>) {
  return buildImportGraph(new Set(Object.keys(files)), (file) =>
    present(files[file], 'files[file]')
  );
}

// regression: cache-hygiene-transitive-reach-expansion
test('cohesion classification stops once a file exceeds the light-file threshold', () => {
  const file = 'platform/core-shared/src/index.ts';
  const importersOf = new Map([
    [
      file,
      new Set(
        Array.from(
          { length: 100 },
          (_, i) => `product/consumer-${i}-client/src/index.ts`
        )
      ),
    ],
  ]);
  const lookup = importersOf.get.bind(importersOf);
  let probes = 0;
  importersOf.get = (key) => {
    probes++;
    return lookup(key);
  };
  expect(fileReachWithin({ importersOf }, file, 2)).toBeNull();
  expect(probes).toBeLessThanOrEqual(2);
});

test('bounded reach preserves threshold decisions through cycles and same-package files', () => {
  const file = 'platform/core-shared/src/index.ts';
  const other = 'platform/core-shared/src/other.ts';
  const consumer = 'product/one-client/src/index.ts';
  const importersOf = new Map([
    [file, new Set([other, consumer])],
    [other, new Set([file])],
    [consumer, new Set(['product/two-client/src/index.ts'])],
  ]);
  for (const limit of [0, 1, 2, 3, 10])
    expect(fileReachWithin({ importersOf }, file, limit)).toEqual(
      fileReach({ importersOf }, file).packages > limit
        ? null
        : fileReach({ importersOf }, file)
    );
});

test('colocated stories and consumers resolve the same production slice', () => {
  const result = graph({
    'platform/ui-client/src/button/index.tsx': "import { Text } from '../text';",
    'platform/ui-client/src/text.tsx': '',
    'platform/ui-client/src/button/button.stories.tsx':
      "import { Button } from './index'; import { Text } from '../text';",
    'product/one-client/src/screen.tsx':
      "import { Button } from '@platform/ui-client/button';",
    'product/two-client/src/screen.tsx':
      "export { Button } from '@platform/ui-client/button';",
  });
  expect(
    [
      ...present(
        result.importersOf.get('platform/ui-client/src/button/index.tsx'),
        "result.importersOf.get('platform/ui-client/src/button/index.tsx')"
      ),
    ].sort()
  ).toEqual([
    'product/one-client/src/screen.tsx',
    'product/two-client/src/screen.tsx',
    'platform/ui-client/src/button/button.stories.tsx',
  ]);
  expect(fileReach(result, 'platform/ui-client/src/text.tsx').packages).toBe(3);
});

// regression: cache-import-resolution-repeated-specifiers
test('many consumers of one module share one resolution search', () => {
  const sources: Record<string, string> = {
    'platform/ui-client/src/button/index.tsx': '',
  };
  for (let i = 0; i < 50; i++)
    sources[`product/consumer-${i}-client/src/screen.tsx`] =
      "import { Button } from '@platform/ui-client/button';";
  const files = new Set(Object.keys(sources));
  const contains = files.has.bind(files);
  let probes = 0;
  files.has = (file) => {
    probes++;
    return contains(file);
  };
  const result = buildImportGraph(files, (file) =>
    present(sources[file], 'sources[file]')
  );
  expect(
    result.importersOf.get('platform/ui-client/src/button/index.tsx')?.size
  ).toBe(50);
  expect(probes).toBeLessThanOrEqual(10);
});

test('resolution preserves extension precedence and resets for every source snapshot', () => {
  const consumer = 'product/one-client/src/screen.tsx';
  const files = {
    [consumer]: "import { Button } from '@platform/ui-client/button';",
    'platform/ui-client/src/button.ts': '',
    'platform/ui-client/src/button/index.tsx': '',
  };
  expect([...graph(files).importersOf.keys()]).toEqual([
    'platform/ui-client/src/button.ts',
  ]);
  expect([
    ...graph({ [consumer]: files[consumer] }).importersOf.keys(),
  ]).toEqual([]);
  expect([
    ...graph({
      [consumer]: files[consumer],
      'platform/ui-client/src/button/index.tsx': '',
    }).importersOf.keys(),
  ]).toEqual(['platform/ui-client/src/button/index.tsx']);
});

// regression: cache-asset-import-reach
test('font stylesheets and static artwork inherit their production consumers', () => {
  const result = graph({
    'platform/ui-client/src/button.tsx':
      "import './button.css'; const mark = new URL('./mark.svg', import.meta.url);",
    'platform/ui-client/src/button.css':
      "@font-face { src: url('./face.woff2') }",
    'platform/ui-client/src/face.woff2': '',
    'platform/ui-client/src/mark.svg': '',
    'product/one-client/src/screen.tsx':
      "import { Button } from '@platform/ui-client/button';",
  });
  expect(fileReach(result, 'platform/ui-client/src/face.woff2').packages).toBe(
    2
  );
  expect(fileReach(result, 'platform/ui-client/src/mark.svg').packages).toBe(2);
});
