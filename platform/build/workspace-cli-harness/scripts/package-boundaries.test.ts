import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { categoryViolations } from './package-boundaries';
import { familyMayDependOn, familyOf } from './package-names';

const workspace = new Map([
  ['@product/y-client', { category: 'client' }],
  ['@product/y-shared', { category: 'shared' }],
  ['@product/y-server', { category: 'server' }],
  ['@product/y-harness', { category: 'harness' }],
]);
const lib = { tier: 'product', sources: [], workspace };

// regression: external-workspace-category
test('upstream workspace packages do not adopt product package categories', () => {
  expect(
    categoryViolations(
      {
        name: '@platform/workspace-cli-harness',
        category: 'harness',
        devDependencies: { '@upstream/tooling': 'workspace:*' },
      },
      { tier: 'product', sources: [] }
    )
  ).toEqual([]);
  expect(
    categoryViolations(
      {
        name: '@platform/workspace-cli-harness',
        category: 'harness',
        devDependencies: { '@platform/missing-category': 'workspace:*' },
      },
      { tier: 'product', sources: [] }
    )
  ).toEqual([
    'devDependencies names @platform/missing-category, whose name spells no category',
  ]);
  expect(
    categoryViolations(
      {
        name: '@product/x-client',
        category: 'client',
        dependencies: { '@product/identity': 'workspace:*' },
      },
      { tier: 'product', sources: [], neutral: new Set(['@product/identity']) }
    )
  ).toEqual([]);
});

describe('package categories', () => {
  test('a package declares a category', () => {
    expect(categoryViolations({ name: '@product/x-client' }, lib)).toEqual([
      'package.json declares no category (one of client, server, isomorphic, shared, harness)',
    ]);
  });

  test('client and server never meet; isomorphic depends on isomorphic only', () => {
    const deps = (category: string, dep: string) =>
      categoryViolations(
        {
          name: `@product/x-${category === 'isomorphic' ? 'shared' : category}`,
          category,
          dependencies: { [dep]: 'workspace:*' },
        },
        lib
      );
    expect(deps('client', '@product/y-server')).toEqual([
      'client package depends on server @product/y-server',
    ]);
    expect(deps('server', '@product/y-client')).toEqual([
      'server package depends on client @product/y-client',
    ]);
    expect(deps('isomorphic', '@product/y-client')).toEqual([
      'isomorphic package depends on client @product/y-client',
    ]);
    expect(deps('isomorphic', '@product/y-server')).toEqual([
      'isomorphic package depends on server @product/y-server',
    ]);
    expect(deps('client', '@product/y-shared')).toEqual([]);
    expect(deps('harness', '@product/y-server')).toEqual([]);
  });
});

describe('package categories: harnesses and sources', () => {
  test('only a harness depends on a harness, even for tests', () => {
    expect(
      categoryViolations(
        {
          name: '@product/x-client',
          category: 'client',
          devDependencies: { '@product/y-harness': 'workspace:*' },
        },
        lib
      )
    ).toEqual([
      'devDependencies names harness @product/y-harness: only a harness depends on a harness',
    ]);
    expect(
      categoryViolations(
        {
          name: '@product/x-client',
          category: 'client',
          devDependencies: { '@product/y-server': 'workspace:*' },
        },
        lib
      )
    ).toEqual([]);
  });

  test('isomorphic source loads nothing that runs on one side only', () => {
    const sources = [
      { path: 'src/a.ts', text: "import { createSignal } from 'solid-js';\n" },
      { path: 'src/b.ts', text: "import { readFileSync } from 'node:fs';\n" },
      { path: 'src/c.ts', text: "import type { JSX } from 'solid-js';\n" },
    ];
    expect(
      categoryViolations(
        { name: '@product/x-shared', category: 'isomorphic' },
        { ...lib, sources }
      )
    ).toEqual([
      'src/a.ts loads solid-js, which does not run everywhere',
      'src/b.ts loads node:fs, which does not run everywhere',
    ]);
  });
});

describe('package families', () => {
  test('families group a sub across its slices', () => {
    expect(familyOf('@product/chess-puzzle-client')).toBe('chess');
    expect(familyOf('@product/app-config-shared')).toBe('app-config');
    expect(familyOf('@product/app-root-client')).toBe('app');
    expect(familyOf('@product/user-search-client')).toBe('user-search');
    expect(familyOf('@platform/ui-client')).toBeUndefined();
    expect(familyOf('@product/app-root-client')).toBe('app');
    expect(familyOf('@product/app-shell-client')).toBe('runtime');
    expect(familyOf('@product/app-shell-vite-server')).toBe('build-tooling');
    expect(familyOf('@product/app-module-shared')).toBe('sub');
    expect(familyOf('@product/game-plugins-harness')).toBe('games');
    expect(familyOf('@product/test-world-harness')).toBe('harness');
  });

  test('unfamiliar and renamed product features cannot pull in the composition root', () => {
    for (const name of [
      'account-privacy-shared',
      'game-session-server',
      'renamed-client',
      'app-shell-new-shared',
    ]) {
      const family = present(familyOf('@product/' + name), name);
      expect(familyMayDependOn(family, 'runtime')).toBe(false);
      expect(familyMayDependOn('app', family)).toBe(false);
      expect(familyMayDependOn('sub', family)).toBe(false);
    }
    expect(familyOf('@product/journey-scenarios-harness')).toBe('integration');
    expect(familyMayDependOn('integration', 'runtime')).toBe(true);
    expect(familyMayDependOn('observatory', 'runtime')).toBe(false);
    expect(familyOf('@upstream/renamed-client')).toBeUndefined();
  });

  test('sub is the algebra family and chess-game-shared stays chess', () => {
    expect(familyOf('@product/app-module-shared')).toBe('sub');
    expect(familyOf('@product/app-module-client')).toBe('sub');
    expect(familyOf('@product/chess-game-shared')).toBe('chess');
    for (const dependency of [
      'billing',
      'chess',
      'friends',
      'games',
      'notifications',
      'profile',
      'search',
      'spaces',
      'user-search',
      'runtime',
      'app',
      'harness',
    ]) {
      expect(familyMayDependOn('sub', dependency)).toBe(false);
    }
    expect(familyMayDependOn('chess', 'sub')).toBe(true);
  });
});

// regression: package-category-source-import-bypass
test('source imports cannot hide a forbidden runtime in devDependencies or syntax', () => {
  const imports = [
    'import { api } from "@product/y-server/api";',
    'export { api } from "@product/y-server/api";',
    'const api = import(`@product/y-server/api`);',
    'const api = require("@product/y-server/api");',
    'import api = require("@product/y-server/api");',
  ];
  for (const text of imports) {
    expect(
      categoryViolations(
        {
          name: '@product/x-client',
          category: 'client',
          devDependencies: { '@product/y-server': 'workspace:*' },
        },
        { ...lib, sources: [{ path: 'src/index.ts', text }] }
      )
    ).toEqual(['src/index.ts: client source imports server @product/y-server']);
  }
  expect(
    categoryViolations(
      { name: '@product/x-client', category: 'client' },
      {
        ...lib,
        sources: [
          {
            path: 'src/index.ts',
            text: '// import "@product/y-server/api";\nconst text = "require(\\"@product/y-server/api\\")";',
          },
        ],
      }
    )
  ).toEqual([]);
});

test('flat package sources do not grow another layer hierarchy', () => {
  expect(
    categoryViolations(
      { name: '@product/x-shared', category: 'isomorphic' },
      {
        ...lib,
        sources: [
          { path: 'src/shared/types.ts', text: 'export type Id = string;' },
        ],
      }
    )
  ).toEqual([
    'src/shared/types.ts: src must be flat; split a vertical slice into its own package',
  ]);
});

test('Hono RPC contracts cross the client boundary through erased types only', () => {
  expect(
    categoryViolations(
      {
        name: '@product/x-client',
        category: 'client',
        devDependencies: { '@product/y-server': 'workspace:*' },
      },
      {
        ...lib,
        sources: [
          {
            path: 'src/api.ts',
            text: 'import type { AppRPC } from "@product/y-server/routes";',
          },
        ],
      }
    )
  ).toEqual([]);
});

test('UI component slices keep stories and local styles beside a JSX entrypoint', () => {
  const manifest = { name: '@platform/ui-client', category: 'client' };
  const sources = [
    {
      path: 'src/button/index.tsx',
      text: 'export function Button() { return <button />; }',
    },
    {
      path: 'src/button/button.stories.tsx',
      text: 'export const Disabled = {};',
    },
  ];
  expect(categoryViolations(manifest, { tier: 'platform', sources })).toEqual(
    []
  );
  expect(
    categoryViolations(manifest, {
      tier: 'product',
      designComponents: true,
      sources,
    })
  ).toEqual([]);
  expect(
    categoryViolations(manifest, { tier: 'product', sources })
  ).toHaveLength(2);
  expect(
    categoryViolations(manifest, {
      tier: 'platform',
      sources: [present(sources[1], 'sources[1]')],
    })
  ).toEqual([
    'src/button/button.stories.tsx: src must be flat; split a vertical slice into its own package',
  ]);
});

test('production imports stay inside the package or use a public module', () => {
  // regression: private-source-import-bypasses-package-boundaries
  const check = (text: string, path = 'src/index.ts') =>
    categoryViolations(
      { name: '@product/auth-shared', category: 'isomorphic' },
      { ...lib, sources: [{ path, text }] }
    );
  expect(
    check(
      'export type { Db } from "../../../../product/infrastructure/infra-database-server/src/private"'
    )
  ).toEqual([
    "src/index.ts: ../../../../product/infrastructure/infra-database-server/src/private leaves the package; import through the owning package's exports",
  ]);
  expect(
    check(
      'import "./sub/../local"; import type { Db } from "@product/infra-storage-shared/types"'
    )
  ).toEqual([]);
  expect(
    check(
      'const identity = <T>(x: T) => x; require("@product/app-shell-shared/api")'
    )[0]
  ).toContain('imports @product/app-shell-shared');
});

test('erased type exports and runtime loads follow their actual environments', () => {
  // regression: bare-node-import-evades-isomorphic-boundary
  const check = (text: string) =>
    categoryViolations(
      { name: '@product/test-shared', category: 'isomorphic' },
      { ...lib, sources: [{ path: 'src/index.ts', text }] }
    );
  expect(check('const fs = await import("fs/promises")')).toEqual([
    'src/index.ts loads fs/promises, which does not run everywhere',
  ]);
  expect(check('export { type FileHandle } from "node:fs/promises"')).toEqual(
    []
  );
  expect(
    check('export { type FileHandle, readFile } from "node:fs/promises"')
  ).toHaveLength(1);
});

test('client packages reject server-only modules and server packages reject client-only modules', () => {
  expect(
    categoryViolations(
      { name: '@product/x-client', category: 'client' },
      { ...lib, sources: [{ path: 'src/a.ts', text: 'import "node:fs";' }] }
    )
  ).toEqual(['src/a.ts: client source loads server-only node:fs']);
  expect(
    categoryViolations(
      { name: '@product/x-client', category: 'client' },
      {
        ...lib,
        sources: [
          { path: 'src/rpc.ts', text: 'import { hc } from "hono/client";' },
        ],
      }
    )
  ).toEqual([]);
  expect(
    categoryViolations(
      { name: '@product/x-server', category: 'server' },
      {
        ...lib,
        sources: [
          {
            path: 'src/view.ts',
            text: 'import { createSignal } from "solid-js";',
          },
        ],
      }
    )
  ).toEqual(['src/view.ts: server source loads client-only solid-js']);
  expect(
    categoryViolations(
      { name: '@product/app-root-client', category: 'client' },
      {
        ...lib,
        sources: [
          {
            path: 'src/bad.ts',
            text: 'import { x } from "@product/sokoban-shared/board";',
          },
        ],
      }
    )[0]
  ).toContain('imports @product/sokoban-shared');
});

import { reviewBoundaryViolations } from './review-boundaries';

describe('walkthrough isolation', () => {
  const review = { name: '@apps/review-console', category: 'harness' };
  test('review consumes contracts and its own HeroUI theme', () => {
    expect(
      reviewBoundaryViolations(review, [
        {
          path: 'src/main.tsx',
          text: "import {Segment} from '@heroui-pro/react/segment';import type {Manifest} from '@product/experience-harness/contracts';import './styles.css'",
        },
      ])
    ).toEqual([]);
  });
  test('prevents production UI leaking through dependencies, CSS and direct paths', () => {
    expect(
      reviewBoundaryViolations(
        {
          ...review,
          dependencies: { '@platform/design-system-client': 'workspace:*' },
        },
        [
          {
            path: 'src/style.css',
            text: '@import "../../../ui/ui-client/src/global.css";',
          },
          {
            path: 'src/page.tsx',
            text: "import '@product/app-root-client/context'",
          },
        ]
      )
    ).toHaveLength(3);
  });
  test('review can read the guide but cannot import recording or discovery code', () => {
    expect(
      reviewBoundaryViolations(review, [
        {
          path: 'src/watch.tsx',
          text: "import '@product/experience-harness/guide';import '@product/experience-harness/input-contracts';import '@product/experience-harness/media';import '@product/experience-harness/coverage'",
        },
      ])
    ).toHaveLength(2);
  });
});

describe('recording isolation', () => {
  test('recorder and contracts cannot consume a presentation layer', () => {
    for (const name of [
      '@apps/developer-console',
      '@product/walkthrough-harness',
      '@product/experience-harness',
    ])
      expect(
        reviewBoundaryViolations({ name, category: 'harness' }, [
          {
            path: 'scripts/walkthroughs/file.ts',
            text: "import 'react';import '@apps/review-console/main'",
          },
        ])
      ).toHaveLength(2);
  });
  test('production cannot load artifacts or the recorder', () => {
    expect(
      reviewBoundaryViolations({ name: '@apps/stack', category: 'client' }, [
        {
          path: 'src/file.ts',
          text: "import '@apps/developer-console/scripts/walkthroughs/capture';import '@product/experience-harness/contracts';import '../../../../.cache/walkthroughs/coverage.json'",
        },
      ])
    ).toHaveLength(3);
  });
});
