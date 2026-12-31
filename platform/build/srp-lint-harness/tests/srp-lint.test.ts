import { expect, test } from 'bun:test';
import { evaluatePackageSrp, measurePackageSrpFindings } from '../src/evaluate';
import { WORKSPACE_SRP_RATCHET } from '../src/ratchet';
import type { SrpPackageInput } from '../src/rules';

function makePackage(
  overrides: Partial<SrpPackageInput> = {}
): SrpPackageInput {
  return {
    pkg: 'product/billing/billing-shared',
    manifest: {
      name: '@product/billing-shared',
      dependencies: {},
      devDependencies: { typescript: 'catalog:', '@types/bun': 'catalog:' },
    },
    modules: [
      {
        path: 'src/a.ts',
        text: "import { b } from './b'; export const a = b;",
      },
      { path: 'src/b.ts', text: 'export const b = 1;' },
    ],
    ...overrides,
  };
}

test('rejects generic catch-all package names', () => {
  const findings = measurePackageSrpFindings(
    makePackage({
      pkg: 'product/play/utils-shared',
      manifest: { name: '@product/utils-shared' },
    })
  );
  expect(findings.map((entry) => entry.rule)).toContain('SRP-PKG-NAME');
});

test('rejects packages exceeding the file count ceiling', () => {
  const modules = Array.from({ length: 21 }, (_, idx) => ({
    path: `src/m${String(idx)}.ts`,
    text:
      idx === 0
        ? 'export const v0 = 0;'
        : `import { v${String(idx - 1)} } from './m${String(idx - 1)}'; export const v${String(idx)} = v${String(idx - 1)};`,
  }));
  const findings = measurePackageSrpFindings(makePackage({ modules }));
  expect(findings.map((entry) => entry.rule)).toContain('SRP-PKG-FILES');
});

test('rejects packages exceeding direct dependency fan-out', () => {
  const dependencies = Object.fromEntries(
    Array.from({ length: 19 }, (_, idx) => [
      `@platform/dep-${String(idx)}`,
      'workspace:*',
    ])
  );
  const findings = measurePackageSrpFindings(
    makePackage({ manifest: { name: '@product/billing-shared', dependencies } })
  );
  expect(findings.map((entry) => entry.rule)).toContain('SRP-PKG-DEPS');
});

test('does not count the packages that other rules require', () => {
  const required = ['@platform/assert-shared', '@platform/clock-client'];
  const dependencies = Object.fromEntries(
    [
      ...Array.from({ length: 18 }, (_, idx) => `@platform/dep-${String(idx)}`),
      ...required,
    ].map((name) => [name, 'workspace:*'])
  );
  const findings = measurePackageSrpFindings(
    makePackage({ manifest: { name: '@product/billing-shared', dependencies } })
  );
  expect(findings.map((entry) => entry.rule)).not.toContain('SRP-PKG-DEPS');
});

test('rejects packages whose internal import graph fractures into 3+ disconnected islands', () => {
  const modules = [
    { path: 'src/alpha.ts', text: 'export const a = 1;' },
    { path: 'src/beta.ts', text: 'export const b = 2;' },
    { path: 'src/gamma.ts', text: 'export const c = 3;' },
    { path: 'src/delta.ts', text: 'export const d = 4;' },
  ];
  const findings = measurePackageSrpFindings(makePackage({ modules }));
  expect(findings.map((entry) => entry.rule)).toContain('SRP-PKG-COHESION');
});

test('lazy entry points connect to their implementation through literal imports', () => {
  const rules = (entry: string) =>
    measurePackageSrpFindings(
      makePackage({
        modules: [
          { path: 'src/main.ts', text: entry },
          { path: 'src/boot.ts', text: "export { app } from './app';" },
          { path: 'src/app.ts', text: 'export const app = 1;' },
          { path: 'scripts/cli.ts', text: 'export const cli = 1;' },
        ],
      })
    ).map((finding) => finding.rule);
  expect(rules("const boot = () => import('./boot');")).not.toContain(
    'SRP-PKG-COHESION'
  );
  expect(rules("// import('./boot')")).toContain('SRP-PKG-COHESION');
  expect(rules("const boot = () => import('./missing');")).toContain(
    'SRP-PKG-COHESION'
  );
});

test('rejects packages containing multiple distinct multi-file prefix clusters', () => {
  const modules = [
    { path: 'src/alpha-one.ts', text: 'export const a1 = 1;' },
    {
      path: 'src/alpha-two.ts',
      text: "import { a1 } from './alpha-one'; export const a2 = a1;",
    },
    {
      path: 'src/alpha-three.ts',
      text: "import { a2 } from './alpha-two'; export const a3 = a2;",
    },
    {
      path: 'src/beta-one.ts',
      text: "import { a3 } from './alpha-three'; export const b1 = a3;",
    },
    {
      path: 'src/beta-two.ts',
      text: "import { b1 } from './beta-one'; export const b2 = b1;",
    },
    {
      path: 'src/beta-three.ts',
      text: "import { b2 } from './beta-two'; export const b3 = b2;",
    },
  ];
  const findings = measurePackageSrpFindings(makePackage({ modules }));
  expect(findings.map((entry) => entry.rule)).toContain(
    'SRP-PKG-PREFIX-CLUSTER'
  );
});

test('rejects grab-bag modules with >10 runtime value exports while allowing type exports', () => {
  const valueExports = Array.from(
    { length: 11 },
    (_, idx) => `export const v${String(idx)} = ${String(idx)};`
  ).join('\n');
  const typeExports = Array.from(
    { length: 15 },
    (_, idx) => `export type T${String(idx)} = number;`
  ).join('\n');
  const bad = measurePackageSrpFindings(
    makePackage({ modules: [{ path: 'src/bag.ts', text: valueExports }] })
  );
  const good = measurePackageSrpFindings(
    makePackage({ modules: [{ path: 'src/types.ts', text: typeExports }] })
  );
  expect(bad.map((entry) => entry.rule)).toContain('SRP-MOD-EXPORTS');
  expect(good).toEqual([]);
});

test('rejects modules declaring too many @io-wall-ok capabilities', () => {
  const findings = measurePackageSrpFindings(
    makePackage({
      modules: [
        {
          path: 'src/kitchen-sink.ts',
          text: '// @io-wall-ok clock filesystem network\nexport const x = 1;',
        },
      ],
    })
  );
  expect(findings.map((entry) => entry.rule)).toContain('SRP-MOD-IO-CAPS');
});

test('rejects exported src functions that branch on a boolean control-flag parameter', () => {
  const bad = measurePackageSrpFindings(
    makePackage({
      modules: [
        {
          path: 'src/worker.ts',
          text: 'export function run(name: string, isRepair: boolean): string { if (isRepair) return `fix ${name}`; return name; }',
        },
      ],
    })
  );
  const badArrow = measurePackageSrpFindings(
    makePackage({
      modules: [
        {
          path: 'src/arrow-worker.ts',
          text: 'export const run = (name: string, isRepair: boolean): string => (isRepair ? `fix ${name}` : name);',
        },
      ],
    })
  );
  const good = measurePackageSrpFindings(
    makePackage({
      modules: [
        {
          path: 'src/worker.ts',
          text: 'export function recordStatus(name: string, active: boolean): { name: string; active: boolean } { return { name, active }; }',
        },
      ],
    })
  );
  expect(bad.map((entry) => entry.rule)).toContain('SRP-FN-BOOL-FLAG');
  expect(badArrow.map((entry) => entry.rule)).toContain('SRP-FN-BOOL-FLAG');
  expect(good).toEqual([]);
});

function booleanFlags(text: string): string[] {
  const modules = [{ path: 'src/conditions.ts', text }];
  return measurePackageSrpFindings(makePackage({ modules }))
    .filter(({ rule }) => rule === 'SRP-FN-BOOL-FLAG')
    .map(({ message }) => message);
}

test('an assertion predicate does not select a mode, but other flags still do', () => {
  for (const declaration of [
    'export function requireValue',
    'export const requireValue = function',
    'export const requireValue =',
  ]) {
    const arrow = declaration.endsWith('=') ? '=>' : '';
    const flags = booleanFlags(`
      ${declaration}(valid: boolean, verbose: boolean): asserts valid ${arrow} {
        if (valid) return;
        throw new Error(verbose ? 'invalid value' : 'invalid');
      }
    `);
    expect(flags).toHaveLength(1);
    expect(flags[0]).toContain('"verbose"');
  }
});

test('ordinary boolean guards and switch selectors are control flags', () => {
  const flags = booleanFlags(`
    export function stop(enabled: boolean): void {
      if (enabled) return;
      cancel();
    }
    export function label(brief: boolean): string {
      switch (brief) {
        case true: return 'OK';
        default: return 'Complete';
      }
    }
  `);
  expect(flags).toHaveLength(2);
  expect(flags[0]).toContain('"enabled"');
  expect(flags[1]).toContain('"brief"');
});

test('rejects wildcard re-exports as unbounded value export surfaces', () => {
  const findings = measurePackageSrpFindings(
    makePackage({
      modules: [{ path: 'src/barrel.ts', text: "export * from './a';" }],
    })
  );
  expect(findings.map((entry) => entry.rule)).toContain('SRP-MOD-EXPORTS');
});

test('enforces exact ratchet: blocks regressions and requires tightening when debt shrinks', () => {
  const target = makePackage({
    modules: [
      {
        path: 'src/a.ts',
        text: '// @io-wall-ok clock filesystem network\nexport const a = 1;',
      },
      {
        path: 'src/b.ts',
        text: '// @io-wall-ok clock filesystem network timers\nexport const b = 1;',
      },
    ],
  });
  const findings = measurePackageSrpFindings(target);
  expect(findings).toHaveLength(2);
  const violations = evaluatePackageSrp({ target, ratchet: {} });
  expect(violations).toHaveLength(2);
  for (const [index, finding] of findings.entries()) {
    expect(violations[index]).toContain(finding.rule);
    expect(violations[index]).toContain(finding.target);
    expect(violations[index]).toContain(finding.message);
    expect(violations[index]).toContain(finding.remedy);
  }
  expect(
    evaluatePackageSrp({
      target,
      ratchet: { 'product/billing/billing-shared': { 'SRP-MOD-IO-CAPS': 2 } },
    })
  ).toEqual([]);
  expect(
    evaluatePackageSrp({
      target: makePackage(),
      ratchet: { 'product/billing/billing-shared': { 'SRP-MOD-IO-CAPS': 1 } },
    })[0]
  ).toContain('improved from ratcheted 1 to 0');
});

test('srp-lint package carries zero ratchet debt', () => {
  expect(
    WORKSPACE_SRP_RATCHET['platform/build/srp-lint-harness']
  ).toBeUndefined();
});

test('a module at the export limit passes and the next export fails', () => {
  const check = (count: number) =>
    evaluatePackageSrp({
      target: makePackage({
        modules: [
          {
            path: 'src/api.ts',
            text: Array.from(
              { length: count },
              (_, index) => 'export const a' + String(index) + ' = 1;'
            ).join('\n'),
          },
        ],
      }),
      ratchet: {},
    });
  expect(check(10)).toEqual([]);
  expect(check(11)[0]).toContain('SRP-MOD-EXPORTS');
});

test('runtime export limits apply to all supported source extensions and export forms', () => {
  const names = Array.from({ length: 10 }, (_, i) => 'v' + String(i));
  const ten = names.map((name) => 'export const ' + name + ' = 1;').join('\n');
  const violations = (path: string, text: string) =>
    evaluatePackageSrp({
      target: makePackage({ modules: [{ path, text }] }),
      ratchet: {},
    });
  for (const path of ['src/m.mts', 'src/m.cts', 'src/m.js', 'scripts/m.mjs']) {
    expect(violations(path, ten + '\nexport default 1;')[0], path).toContain(
      'SRP-MOD-EXPORTS'
    );
  }
  for (const path of ['src/m.d.mts', 'src/m.test.js', 'src/m.stories.tsx']) {
    expect(violations(path, ten + '\nexport default 1;'), path).toEqual([]);
  }
  for (const extra of ["export * as api from './api';", 'export default 1;']) {
    expect(violations('src/m.ts', ten + '\n' + extra)[0]).toContain(
      'SRP-MOD-EXPORTS'
    );
  }
  expect(
    violations(
      'src/m.ts',
      'export const {' + names.join(',') + ', rest} = values;'
    )[0]
  ).toContain('SRP-MOD-EXPORTS');
});

test('only the implementation contributes a runtime export for overloaded functions', () => {
  const source = Array.from(
    { length: 10 },
    (_, i) => 'export function pick(value: ' + String(i) + '): number;'
  );
  source.push('export function pick(value: number) { return value; }');
  expect(
    evaluatePackageSrp({
      target: makePackage({
        modules: [{ path: 'src/m.ts', text: source.join('\n') }],
      }),
      ratchet: {},
    })
  ).toEqual([]);
});

test('self imports connect the source actually exposed by the package', () => {
  const rules = (specifier: string, target: string) =>
    measurePackageSrpFindings(
      makePackage({
        manifest: {
          name: '@product/billing-shared',
          exports: { './*': [target] },
        },
        modules: [
          { path: 'src/main.ts', text: `import '${specifier}';` },
          { path: 'src/boot.ts', text: "export { app } from './app';" },
          { path: 'src/app.ts', text: 'export const app = 1;' },
          { path: 'scripts/cli.ts', text: 'export const cli = 1;' },
        ],
      })
    ).map((finding) => finding.rule);
  const self = '@product/billing-shared/boot';
  expect(rules(self, './src/*.ts')).not.toContain('SRP-PKG-COHESION');
  expect(rules(self, './lib/*.ts')).toContain('SRP-PKG-COHESION');
  expect(rules('@product/other-shared/boot', './src/*.ts')).toContain(
    'SRP-PKG-COHESION'
  );
});

test('a self import fills every wildcard of the exported target', () => {
  const findings = measurePackageSrpFindings(
    makePackage({
      manifest: {
        name: '@product/billing-shared',
        exports: { './*': ['./src/*/*.ts'] },
      },
      modules: [
        {
          path: 'src/main.ts',
          text: "import '@product/billing-shared/boot';",
        },
        { path: 'src/boot/boot.ts', text: "export { app } from '../app';" },
        { path: 'src/app.ts', text: 'export const app = 1;' },
        { path: 'scripts/cli.ts', text: 'export const cli = 1;' },
      ],
    })
  ).map((finding) => finding.rule);
  expect(findings).not.toContain('SRP-PKG-COHESION');
});
