export type ToolchainManifest = {
  readonly scripts?: Readonly<Record<string, string>>;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
  readonly patchedDependencies?: unknown;
  readonly engines?: Readonly<Record<string, string>>;
  readonly packageManager?: string;
  readonly catalog?: Readonly<Record<string, string>>;
};

export const FORBIDDEN_DEPENDENCIES: Readonly<Record<string, string>> = {
  prettier: 'Biome formats',
  oxlint: '`bun lint`',
  'oxlint-tsgolint': '`bun lint --type-aware`',
  eslint: '`bun lint` with `jsPlugins`',
  'typescript-eslint': '`bun lint --type-aware`',
  jest: '`bun test`',
  'ts-jest': '`bun test`',
  'babel-jest': '`bun test`',
  vitest: '`bun test`',
  mocha: '`bun test`',
  ava: '`bun test`',
  c8: '`bun test --coverage`',
  nyc: '`bun test --coverage`',
  istanbul: '`bun test --coverage`',
  'ts-node': '`bun` runs TypeScript directly',
  tsx: '`bun` runs TypeScript directly',
  nodemon: '`bun --watch`',
  'chokidar-cli': '`bun --watch`',
  webpack: 'Vite (Rolldown) bundles apps, `Bun.build` bundles scripts',
  parcel: 'Vite (Rolldown) bundles apps, `Bun.build` bundles scripts',
  rollup: 'Vite (Rolldown) bundles apps, `Bun.build` bundles scripts',
  tsup: '`Bun.build` bundles scripts',
  unbuild: '`Bun.build` bundles scripts',
  esbuild: '`Bun.build` bundles scripts, Vite (Rolldown) bundles apps',
  sucrase: 'Bun and Oxc transform',
  rimraf: '`removeTree` from `@platform/fs-server/remove-tree`',
  'cross-env': 'Bun runs scripts with inline environment assignments',
  dotenv: 'Bun loads `.env` files; secrets come from `secrets-run.ts`',
  concurrently: 'Turborepo `with` runs tasks side by side',
  'npm-run-all': 'Turborepo `dependsOn` orders tasks',
  'npm-run-all2': 'Turborepo `dependsOn` orders tasks',
  husky: 'no git hooks',
  'lint-staged': 'no git hooks',
  lefthook: 'no git hooks',
  'simple-git-hooks': 'no git hooks',
  commitlint: 'no git hooks',
  nx: 'Turborepo is the only task runner',
  lerna: 'Turborepo is the only task runner',
  madge: 'knip and `deps:cycles` analyse the graph',
  'dependency-cruiser': 'knip and `deps:cycles` analyse the graph',
  puppeteer: 'Playwright drives browsers',
  cypress: 'Playwright drives browsers',
  jsdom: 'happy-dom is the DOM',
  execa: '`@platform/os-server` owns process I/O',
  zx: '`@platform/os-server` owns process I/O',
  shelljs: '`@platform/os-server` owns process I/O',
  'node-fetch': '`@platform/http-client-shared` owns HTTP',
  'cross-fetch': '`@platform/http-client-shared` owns HTTP',
  axios: '`@platform/http-client-shared` owns HTTP',
  got: '`@platform/http-client-shared` owns HTTP',
  glob: '`Bun.Glob` or `@platform/glob-match-shared`',
  'fast-glob': '`Bun.Glob` or `@platform/glob-match-shared`',
  globby: '`Bun.Glob` or `@platform/glob-match-shared`',
  npm: 'Bun installs',
  pnpm: 'Bun installs',
  yarn: 'Bun installs',
};

const FORBIDDEN_DEPENDENCY_PREFIXES: Readonly<Record<string, string>> = {
  '@typescript-eslint/': '`bun lint --type-aware`',
  '@jest/': '`bun test`',
  '@vitest/': '`bun test`',
  '@swc/': 'Bun and Oxc transform',
  'prettier-plugin-': 'Biome formats (`bun fmt`)',
};

const FORBIDDEN_FILE_NAMES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^package-lock\.json$|^npm-shrinkwrap\.json$/, 'Bun writes `bun.lock` only'],
  [/^yarn\.lock$|^\.yarnrc(\.yml)?$/, 'Bun writes `bun.lock` only'],
  [
    /^pnpm-lock\.yaml$|^pnpm-workspace\.yaml$|^\.pnpmfile\.cjs$/,
    'Bun workspaces only',
  ],
  [/^\.npmrc$/, 'Bun reads `bunfig.toml`'],
  [/^\.prettier(rc.*|ignore)$|^prettier\.config\./, 'Biome formats'],
  [
    /^\.eslint(rc.*|ignore)$|^eslint\.config\./,
    '`bun lint` reads `oxlint.config.mts`',
  ],
  [
    /^jest\.config\.|^vitest\.config\.|^vitest\.workspace\.|^\.mocharc/,
    '`bun test`',
  ],
  [/^(tsup|webpack|rollup)\.config\./, 'Vite or `Bun.build`'],
  [/^nx\.json$|^lerna\.json$/, 'Turborepo is the only task runner'],
  [/^\.babelrc|^babel\.config\./, 'Babel only inside the Solid test transform'],
  [
    /^Makefile$|^justfile$|^Taskfile\.ya?ml$/,
    'Turborepo is the only task runner',
  ],
  [/^lefthook\.ya?ml$|^\.lintstagedrc|^\.huskyrc/, 'no git hooks'],
  [
    /^\.nvmrc$|^\.node-version$|^\.tool-versions$/,
    '`mise.toml` is the only toolchain pin',
  ],
];

const FORBIDDEN_FILE_PREFIXES: readonly string[] = ['.husky/'];

const FILE_EXEMPT_PATHS: ReadonlySet<string> = new Set([
  'platform/testing/bun-test-solid-client/src/babel.config.cjs',
]);

const FORBIDDEN_COMMANDS: Readonly<Record<string, string>> = {
  npx: '`bunx`',
  npm: '`bun`',
  pnpm: '`bun`',
  yarn: '`bun`',
  corepack: '`mise` pins Bun',
  'ts-node': '`bun`',
  tsx: '`bun`',
  nodemon: '`bun --watch`',
  python: 'a Bun TypeScript script',
  python3: 'a Bun TypeScript script',
};

const COMMAND_POSITION =
  /(?:^\s*(?:-\s+)?(?:run:\s+)?|[;&|(]\s*|\b(?:exec|env|xargs|time)\s+)(npx|npm|pnpm|yarn|corepack|ts-node|tsx|nodemon|python3?)\s+[-./\w@]/;

const SPAWN_CALL = /\b(?:spawn|spawnSync|execFile|execFileSync)\(/g;
const SPAWNED_MANAGERS = ['npx', 'npm', 'pnpm', 'yarn', 'corepack'] as const;
const QUOTES = new Set(["'", '"', '`']);

function skipWhitespace(text: string, start: number): number {
  for (let i = start; i < text.length; i += 1) {
    if ((text[i] ?? '').trim() !== '') return i;
  }
  return text.length;
}

function findSpawnedPackageManager(text: string): string | undefined {
  let scannedUntil = 0;
  for (const match of text.matchAll(SPAWN_CALL)) {
    if (match.index === undefined) continue;
    const afterOpen = match.index + match[0].length;
    if (afterOpen < scannedUntil) continue;
    let index = skipWhitespace(text, afterOpen);
    if (text[index] === '[') index = skipWhitespace(text, index + 1);
    if (QUOTES.has(text[index] ?? '')) {
      const start = index + 1;
      const command = SPAWNED_MANAGERS.find(
        (name) =>
          text.startsWith(name, start) &&
          QUOTES.has(text[start + name.length] ?? '')
      );
      if (command !== undefined) return command;
    }
    scannedUntil = index;
  }
  return undefined;
}

const CANONICAL_TYPECHECK =
  /^tsc --noEmit --incremental --tsBuildInfoFile \.cache\/tc\.tsbuildinfo -p (\.\/)?tsconfig(\.tc)?\.json$/;

export const APPROVED_MISE_TOOLS: Readonly<Record<string, string>> = {
  bun: 'runtime, package manager, test runner, script bundler',
  node: 'Node-compatible runtime for Wrangler, Storybook and Lingui',
  gh: 'GitHub API and workflow dispatch',
  gitleaks: 'secret scanning',
  actionlint: 'workflow syntax',
  zizmor: 'workflow security',
  duckdb: 'analytics queries',
  opentofu: 'infrastructure apply',
  conftest: 'infrastructure policy',
  tflint: 'infrastructure lint',
  'ast-grep': 'structural search and comment scanning of non-TypeScript files',
  uv: 'Python environments for agent tooling',
  java: 'model checker runtime',
  swift: 'native Swift builds',
  'pipx:graphifyy': 'code knowledge graph',
  'pipx:serena-agent': 'semantic code navigation',
  'http:alloy': 'relational model finder',
  'http:apalache': 'symbolic model checker',
  'http:lean': 'machine-checked proofs',
  'http:chrome-for-testing': 'hosted browser verification',
};

export function forbiddenDependencyViolations(
  manifest: ToolchainManifest
): readonly string[] {
  const declared = {
    ...manifest.optionalDependencies,
    ...manifest.devDependencies,
    ...manifest.dependencies,
  };
  const issues = Object.keys(declared).flatMap((name) => {
    const prefix = Object.keys(FORBIDDEN_DEPENDENCY_PREFIXES).find((p) =>
      name.startsWith(p)
    );
    const instead =
      FORBIDDEN_DEPENDENCIES[name] ??
      (prefix === undefined
        ? undefined
        : FORBIDDEN_DEPENDENCY_PREFIXES[prefix]);
    return instead === undefined ? [] : [`depends on ${name}; use ${instead}`];
  });
  if (manifest.patchedDependencies !== undefined)
    issues.push(
      'Remove patchedDependencies and use an unmodified upstream dependency.'
    );
  return issues;
}

export function catalogBypassViolations(
  manifest: ToolchainManifest,
  catalog: Readonly<Record<string, string>>
): readonly string[] {
  const declared = {
    ...manifest.optionalDependencies,
    ...manifest.devDependencies,
    ...manifest.dependencies,
  };
  return Object.entries(declared)
    .filter(([name, range]) => name in catalog && range !== 'catalog:')
    .map(
      ([name, range]) =>
        `${name} is pinned once in the root catalog; declare "catalog:" instead of "${range}"`
    );
}

export function typecheckViolations(
  manifest: ToolchainManifest
): readonly string[] {
  const script = manifest.scripts?.['tc'];
  if (script === undefined || !script.startsWith('tsc ')) return [];
  const declared = {
    ...manifest.devDependencies,
    ...manifest.dependencies,
  };
  return [
    ...(CANONICAL_TYPECHECK.test(script)
      ? []
      : [
          `tc is \`${script}\`; use \`tsc --noEmit --incremental --tsBuildInfoFile .cache/tc.tsbuildinfo -p ./tsconfig.tc.json\``,
        ]),
    ...('@typescript/native' in declared
      ? []
      : [
          'tc runs `tsc` without "@typescript/native": "catalog:", so it resolves the JavaScript TypeScript 6 compiler (several times slower, more memory)',
        ]),
  ];
}

export function forbiddenCommandViolations(
  where: string,
  text: string
): readonly string[] {
  const violations: string[] = [];
  for (const [index, line] of text.split('\n').entries()) {
    const command = COMMAND_POSITION.exec(line)?.[1];
    if (command === undefined) continue;
    violations.push(
      `${where}:${index + 1} runs \`${command}\`; use ${FORBIDDEN_COMMANDS[command]}`
    );
  }
  return violations;
}

export function forbiddenSpawnViolations(
  sources: ReadonlyArray<{ readonly path: string; readonly text: string }>
): readonly string[] {
  return sources
    .filter(({ path }) => !path.endsWith('.test.ts'))
    .flatMap(({ path, text }) => {
      const command = findSpawnedPackageManager(text);
      return command === undefined
        ? []
        : [
            `${path} spawns \`${command}\`; spawn \`bunx\` or \`bun\` (Bun is the package manager and runtime)`,
          ];
    });
}

export function forbiddenFileViolations(
  paths: readonly string[]
): readonly string[] {
  return paths.flatMap((path) => {
    if (FILE_EXEMPT_PATHS.has(path)) return [];
    const name = path.slice(path.lastIndexOf('/') + 1);
    const rule = FORBIDDEN_FILE_NAMES.find(([pattern]) => pattern.test(name));
    if (rule !== undefined)
      return [`${path} is a competing tool's file: ${rule[1]}`];
    return FORBIDDEN_FILE_PREFIXES.some(
      (prefix) => path.startsWith(prefix) || path.includes(`/${prefix}`)
    )
      ? [`${path} is a competing tool's file: no git hooks`]
      : [];
  });
}

export function packageToolchainViolations(input: {
  readonly manifest: ToolchainManifest;
  readonly paths: readonly string[];
  readonly sources: ReadonlyArray<{
    readonly path: string;
    readonly text: string;
  }>;
}): readonly string[] {
  const scripts = Object.entries(input.manifest.scripts ?? {});
  return [
    ...forbiddenDependencyViolations(input.manifest),
    ...typecheckViolations(input.manifest),
    ...scripts.flatMap(([name, body]) =>
      forbiddenCommandViolations(`scripts.${name}`, body)
    ),
    ...forbiddenFileViolations(input.paths),
    ...forbiddenSpawnViolations(input.sources),
  ];
}

function isAsciiDigit(char: string | undefined): boolean {
  return char !== undefined && char >= '0' && char <= '9';
}

function readDigitSpan(range: string, start: number): number {
  for (let i = start; i < range.length; i += 1) {
    if (!isAsciiDigit(range[i])) return i;
  }
  return range.length;
}

function versionOf(range: string): readonly [number, number, number] | null {
  let major: readonly [number, number] | null = null;
  let minor: readonly [number, number] | null = null;
  let resumeAt = 0;
  for (let i = 0; i < range.length; i += 1) {
    if (i < resumeAt) continue;
    if (!isAsciiDigit(range[i])) {
      major = null;
      minor = null;
      continue;
    }
    const end = readDigitSpan(range, i);
    if (major === null) major = [i, end];
    else if (minor === null) minor = [i, end];
    else
      return [
        Number(range.slice(major[0], major[1])),
        Number(range.slice(minor[0], minor[1])),
        Number(range.slice(i, end)),
      ];
    if (range[end] !== '.' || !isAsciiDigit(range[end + 1])) {
      major = null;
      minor = null;
    }
    resumeAt = end + 1;
  }
  return null;
}

function atMost(
  left: readonly [number, number, number],
  right: readonly [number, number, number]
): boolean {
  for (const [index, part] of left.entries())
    if (part !== right[index]) return part < (right[index] ?? 0);
  return true;
}

function packageManagerViolations(input: {
  readonly manifest: ToolchainManifest;
  readonly miseTools: Readonly<Record<string, unknown>>;
}): readonly string[] {
  const pinned = input.miseTools['bun'];
  const declared = input.manifest.packageManager;
  const catalogTypes = input.manifest.catalog?.['@types/bun'];
  const bun = typeof pinned === 'string' ? versionOf(pinned) : null;
  const types = catalogTypes === undefined ? null : versionOf(catalogTypes);
  const violations: string[] = [];
  if (declared !== `bun@${String(pinned)}`)
    violations.push(
      `package.json packageManager is "${declared}" but mise.toml pins bun ${String(pinned)}; they must match`
    );
  if (
    bun !== null &&
    types !== null &&
    (bun[0] !== types[0] || bun[1] !== types[1])
  )
    violations.push(
      `catalog @types/bun ${catalogTypes} is not the ${bun[0]}.${bun[1]} line of Bun ${String(pinned)}`
    );
  return violations;
}

function nodeViolations(input: {
  readonly manifest: ToolchainManifest;
  readonly miseTools: Readonly<Record<string, unknown>>;
}): readonly string[] {
  const pinned = input.miseTools['node'];
  const node = typeof pinned === 'string' ? versionOf(pinned) : null;
  if (node === null) return ['mise.toml does not pin node'];
  const violations: string[] = [];
  const floor = versionOf(input.manifest.engines?.['node'] ?? '');
  if (floor !== null && !atMost(floor, node))
    violations.push(
      `package.json engines.node ${input.manifest.engines?.['node']} is newer than mise.toml node ${String(pinned)}`
    );
  return violations;
}

function nativeCompilerViolations(
  catalog: Readonly<Record<string, string>>
): readonly string[] {
  const native = catalog['@typescript/native'] ?? '';
  const nativeVersion = versionOf(native);
  if (native.startsWith('npm:typescript@') && (nativeVersion?.[0] ?? 0) >= 7)
    return [];
  return [
    `catalog @typescript/native is "${native}"; it must alias npm:typescript@7 or newer, the native compiler that \`tc\` runs`,
  ];
}

function biomeSchemaViolations(
  catalog: Readonly<Record<string, string>>,
  biomeSchema: string
): readonly string[] {
  const biome = /schemas\/(\d+\.\d+\.\d+)\//.exec(biomeSchema)?.[1];
  if (biome === catalog['@biomejs/biome']) return [];
  return [
    `biome.json $schema is Biome ${biome}; catalog @biomejs/biome is ${catalog['@biomejs/biome']}`,
  ];
}

function turboSchemaViolations(
  catalog: Readonly<Record<string, string>>,
  turboSchema: string
): readonly string[] {
  const turbo = /v(\d+)-(\d+)-(\d+)\.turborepo/.exec(turboSchema);
  const turboFloor = versionOf(catalog['turbo'] ?? '');
  if (
    turbo === null ||
    turboFloor === null ||
    atMost([Number(turbo[1]), Number(turbo[2]), Number(turbo[3])], turboFloor)
  )
    return [];
  return [
    `turbo.json $schema is Turborepo ${turbo[1]}.${turbo[2]}.${turbo[3]}, newer than catalog turbo ${catalog['turbo']}`,
  ];
}

function checkerViolations(input: {
  readonly manifest: ToolchainManifest;
  readonly biomeSchema: string;
  readonly turboSchema: string;
}): readonly string[] {
  const catalog = input.manifest.catalog ?? {};
  return [
    ...nativeCompilerViolations(catalog),
    ...biomeSchemaViolations(catalog, input.biomeSchema),
    ...turboSchemaViolations(catalog, input.turboSchema),
  ];
}

function miseToolViolations(
  tools: Readonly<Record<string, unknown>>
): readonly string[] {
  const unapproved = Object.keys(tools)
    .filter((name) => !(name in APPROVED_MISE_TOOLS))
    .map(
      (name) =>
        `mise.toml installs ${name}, which is not an approved tool; add it to APPROVED_MISE_TOOLS in platform/build/workspace-cli-harness/scripts/toolchain-policy.ts with its one responsibility`
    );
  const purposes = new Map<string, string>();
  const duplicated = Object.keys(APPROVED_MISE_TOOLS).flatMap((name) => {
    const purpose = APPROVED_MISE_TOOLS[name] ?? '';
    const first = purposes.get(purpose);
    purposes.set(purpose, first ?? name);
    return first === undefined
      ? []
      : [`${name} and ${first} share the responsibility "${purpose}"`];
  });
  return [...unapproved, ...duplicated];
}

export function rootToolchainViolations(input: {
  readonly manifest: ToolchainManifest;
  readonly miseTools: Readonly<Record<string, unknown>>;
  readonly biomeSchema: string;
  readonly turboSchema: string;
  readonly paths: readonly string[];
  readonly commandFiles: ReadonlyArray<{
    readonly path: string;
    readonly text: string;
  }>;
}): readonly string[] {
  return [
    ...forbiddenDependencyViolations(input.manifest),
    ...catalogBypassViolations(input.manifest, input.manifest.catalog ?? {}),
    ...(input.paths.includes('bun.lock') ? [] : ['bun.lock is missing']),
    ...forbiddenFileViolations(input.paths),
    ...packageManagerViolations(input),
    ...nodeViolations(input),
    ...checkerViolations(input),
    ...miseToolViolations(input.miseTools),
    ...Object.entries(input.manifest.scripts ?? {}).flatMap(([name, body]) =>
      forbiddenCommandViolations(`scripts.${name}`, body)
    ),
    ...input.commandFiles.flatMap(({ path, text }) =>
      forbiddenCommandViolations(path, text)
    ),
  ];
}
