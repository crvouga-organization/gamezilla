import ts from 'typescript';
import { DBC_ENFORCEMENT_FILES } from './dbc-rules';
import { isRecord as isJson } from './json-narrow';
import { walkSyntaxTree } from './source-imports';

export const REQUIRED_COMPILER_OPTIONS: Readonly<Record<string, boolean>> = {
  strict: true,
  noUncheckedIndexedAccess: true,
  exactOptionalPropertyTypes: true,
  noPropertyAccessFromIndexSignature: true,
  noImplicitReturns: true,
  noFallthroughCasesInSwitch: true,
  noImplicitOverride: true,
  useUnknownInCatchVariables: true,
  allowUnreachableCode: false,
  allowUnusedLabels: false,
  forceConsistentCasingInFileNames: true,
  noUnusedLocals: true,
  noUnusedParameters: true,
  verbatimModuleSyntax: true,
  isolatedModules: true,
  noUncheckedSideEffectImports: true,
};

const WEAKENING_OPTIONS: Readonly<Record<string, boolean>> = {
  noImplicitAny: false,
  strictNullChecks: false,
  strictBuiltinIteratorReturn: false,
  strictFunctionTypes: false,
  strictBindCallApply: false,
  strictPropertyInitialization: false,
  noImplicitThis: false,
  alwaysStrict: false,
  noCheck: true,
  suppressExcessPropertyErrors: true,
  suppressImplicitAnyIndexErrors: true,
};

const GUARDED_BIOME_RULES = {
  complexity: 'noBannedTypes noCommaOperator noForEach',
  correctness:
    'noConstAssign noConstantCondition noEmptyPattern noInvalidUseBeforeDeclaration noSwitchDeclarations noUndeclaredDependencies noUnreachable noUnsafeFinally noUnsafeOptionalChaining noUnusedImports noUnusedInstantiation noUnusedVariables',
  nursery:
    'noFloatingPromises noImpliedEval noMisusedPromises useExhaustiveSwitchCases',
  security:
    'noBlankTarget noDangerouslySetInnerHtml noDangerouslySetInnerHtmlWithChildren noGlobalEval',
  style: 'useConst',
  suspicious:
    'noAsyncPromiseExecutor noConstantBinaryExpressions noDebugger noDoubleEquals noDuplicateDependencies noDuplicateObjectKeys noExplicitAny noExportsInTest noFallthroughSwitchClause noImplicitAnyLet noImportCycles noPrototypeBuiltins noRedeclare noSelfCompare noSkippedTests noVar noWith useErrorMessage',
};

const BIOME_CAPS = {
  noExcessiveCognitiveComplexity: ['complexity', 'maxAllowedComplexity', 20],
  noExcessiveLinesPerFunction: ['complexity', 'maxLines', 70],
  useMaxParams: ['complexity', 'max', 4],
  noExcessiveNestedCallbacks: ['nursery', 'max', 3],
  noExcessiveLinesPerFile: ['style', 'maxLines', 500],
  noExcessiveClassesPerFile: ['style', 'maxClasses', 1],
} as const;

type Json = Record<string, unknown>;

function inheritsStrictBase(path: string, parent: unknown): boolean {
  const depth = path.split('/').length - 1;
  const prefix = depth === 0 ? './' : '../'.repeat(depth);
  return (
    parent === prefix + 'tsconfig.base.json' ||
    (path !== 'tsconfig.paths.json' &&
      parent === prefix + 'tsconfig.paths.json')
  );
}

export function tsconfigViolations(path: string, text: string): string[] {
  const parsed = ts.parseConfigFileTextToJson(path, text);
  const config: unknown = parsed.config;
  if (parsed.error || !isJson(config))
    return [`${path}: invalid TypeScript configuration`];
  const options = Object.hasOwn(config, 'compilerOptions')
    ? config['compilerOptions']
    : {};
  if (!isJson(options)) return [`${path}: invalid compilerOptions`];
  const isBase = path === 'tsconfig.base.json';
  const issues: string[] = [];
  if (
    isBase
      ? config['extends'] !== undefined
      : !inheritsStrictBase(path, config['extends'])
  )
    issues.push(
      `${path}: compiler settings must originate in tsconfig.base.json`
    );
  return [...issues, ...compilerOptionViolations(path, options, isBase)];
}

function compilerOptionViolations(
  path: string,
  options: Json,
  isBase: boolean
): string[] {
  const issues: string[] = [];
  for (const [name, required] of Object.entries(REQUIRED_COMPILER_OPTIONS)) {
    const value = options[name];
    if (isBase && value !== required)
      issues.push(`${path}: compilerOptions.${name} must be ${required}`);
    if (!isBase && value !== undefined && value !== required)
      issues.push(
        `${path}: compilerOptions.${name} weakens the base to ${String(value)}`
      );
  }
  for (const [name, weak] of Object.entries(WEAKENING_OPTIONS)) {
    if (options[name] !== undefined && options[name] !== !weak)
      issues.push(
        `${path}: compilerOptions.${name}=${String(options[name])} weakens static analysis`
      );
  }
  return issues;
}

function ruleLevel(entry: unknown): string | undefined {
  if (typeof entry === 'string') return entry;
  return isJson(entry) && typeof entry['level'] === 'string'
    ? entry['level']
    : undefined;
}

function ruleLimit(entry: unknown, option: string): number | undefined {
  if (!isJson(entry) || !isJson(entry['options'])) return undefined;
  const n = entry['options'][option];
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0
    ? n
    : undefined;
}

function lookupRule(rules: Json, group: string, name: string): unknown {
  const groupRules = rules[group];
  return isJson(groupRules) ? groupRules[name] : undefined;
}

function biomeGuardIssues(rules: Json): string[] {
  const issues: string[] = [];
  for (const [group, names] of Object.entries(GUARDED_BIOME_RULES)) {
    for (const name of names.split(' '))
      if (ruleLevel(lookupRule(rules, group, name)) !== 'error')
        issues.push(`biome.json: linter rule ${group}/${name} must be "error"`);
  }
  return issues;
}

function biomeCapIssues(rules: Json): string[] {
  const issues: string[] = [];
  for (const [name, [group, option, cap]] of Object.entries(BIOME_CAPS)) {
    const entry = lookupRule(rules, group, name);
    const limit = ruleLimit(entry, option);
    if (ruleLevel(entry) !== 'error')
      issues.push(`biome.json: ${name} must be "error"`);
    else if (limit === undefined || limit > cap)
      issues.push(`biome.json: ${name} may not exceed ${cap}`);
  }
  return issues;
}

function biomeOverrideIssues(config: Json): string[] {
  return 'overrides' in config
    ? [
        'biome.json: overrides are not allowed; every rule applies to every file',
      ]
    : [];
}

export function biomeViolations(config: unknown): string[] {
  if (!isJson(config) || !isJson(config['linter']))
    return ['biome.json: the linter section is missing'];
  const rules = config['linter']['rules'];
  if (!isJson(rules)) return ['biome.json: linter.rules is missing'];
  return [
    ...biomeScope(config, config['linter']),
    ...biomeGuardIssues(rules),
    ...biomeCapIssues(rules),
    ...biomeOverrideIssues(config),
  ];
}

const OXLINT_REQUIREMENTS: readonly (readonly [RegExp, string])[] = [
  [/denyWarnings:\s*true/, 'options.denyWarnings must be true'],
  [
    /reportUnusedDisableDirectives:\s*'error'/,
    'unused disable directives must be errors',
  ],
  [/typeAware:\s*true/, 'options.typeAware must be true'],
];

export function oxlintViolations(configSource: string): string[] {
  const issues = OXLINT_REQUIREMENTS.filter(
    ([pattern]) => !pattern.test(configSource)
  ).map(([, message]) => `oxlint.config.mts: ${message}`);
  if (/['"]warn['"]/.test(configSource))
    issues.push(
      'oxlint.config.mts: a rule is a warning; every rule is an error or off'
    );
  return issues;
}

export const BLOCKING_WORKFLOWS = [
  'factory-scope.yml',
  'ui-quality.yml',
  'verify-pr.yml',
  'deploy.yml',
  'verify-nightly.yml',
  'infra.yml',
] as const;
const EVASIONS = [
  /continue-on-error:\s*(?!false\b)\S+/,
  /\|\|\s*true\b/,
  /^\s*if:\s*false\s*$/m,
];

function blockingText(name: string, text: string): string {
  if (name !== 'verify-nightly.yml') return text;
  return text
    .replaceAll(
      /(- name: Build shared prerequisites and warm their cache\n[ \t]*continue-on-error:[ \t]*)true/g,
      '$1false'
    )
    .replaceAll(
      /continue-on-error:[ \t]*true(?=[ \t]*\n[ \t]*uses:[ \t]*actions\/upload-artifact@[^\n]*\n[ \t]*with:[ \t]*\n[ \t]*name:[ \t]*(?:observability-traces-|turbo-summary-))/g,
      'continue-on-error: false'
    );
}

export function workflowViolations(
  workflows: ReadonlyMap<string, string>
): string[] {
  const issues: string[] = [];
  for (const name of BLOCKING_WORKFLOWS) {
    const raw = workflows.get(name);
    if (raw === undefined) {
      issues.push(`.github/workflows/${name}: a required workflow is missing`);
      continue;
    }
    const text = blockingText(name, raw);
    for (const evasion of EVASIONS)
      if (evasion.test(text))
        issues.push(
          `.github/workflows/${name}: ${evasion.source} lets a failing check pass`
        );
  }
  return issues;
}

export const P10_ENFORCEMENT_FILES: readonly string[] = [
  ...[
    'analyze config-policy lint policy recursion rules scope sources coverage',
    'walk fixture-shape fixtures-control-flow fixtures-state-and-types',
    'loop-bounds syntax syntax-bans',
  ]
    .join(' ')
    .split(' ')
    .map(
      (name) => `platform/build/workspace-cli-harness/scripts/p10-${name}.ts`
    ),
  ...DBC_ENFORCEMENT_FILES,
  'platform/build/workspace-cli-harness/scripts/lint-package.ts',
  'platform/build/workspace-cli-harness/p10-coverage.json',
  'biome.json',
  'oxlint.config.mts',
  'tsconfig.base.json',
];

const WIRING_CHECKS: readonly (readonly [RegExp, number, string])[] = [
  [/powerOfTenOk\(/g, 3, 'Power of 10 check in package and root lint'],
  [/dbcOk\(/g, 2, 'Design by Contract check in package and root lint'],
  [/dbcTypesOk\(/g, 1, 'type-aware Design by Contract check in package lint'],
  [
    /sourceCommentsOk\(/g,
    2,
    'source comment verification in package and root lint',
  ],
];

export function wiringViolations(lintPackageSource: string): string[] {
  return WIRING_CHECKS.filter(
    ([pattern, min]) => (lintPackageSource.match(pattern)?.length ?? 0) < min
  ).map(
    ([, , label]) =>
      `platform/build/workspace-cli-harness/scripts/lint-package.ts: missing ${label}`
  );
}

function biomeScope(config: Json, linter: Json): string[] {
  const files = config['files'];
  const formatter = config['formatter'];
  if (
    !isJson(files) ||
    !isJson(formatter) ||
    formatter['enabled'] !== true ||
    linter['enabled'] !== true
  )
    return ['biome.json: require enabled formatting and linting'];
  if (
    JSON.stringify(files['includes']) !==
      JSON.stringify([
        '**',
        '!.github/workflows',
        '!!**/node_modules',
        '!!**/dist',
        '!!**/.wrangler',
        '!!**/.turbo',
        '!!**/.cache',
        '!**/*.lock',
        '!product/app-shell/app-root-shared/locales/*/messages.ts',
        '!apps/stack/public/sql-workers/**/*.js',
        '!apps/developer-console/public/sql-workers/**/*.js',
        '!qa',
      ]) ||
    JSON.stringify(linter['includes']) !==
      JSON.stringify([
        '**',
        '!**/.wrangler/**',
        '!**/babel.config.js',
        '!**/lingui.config.*',
        '!**/*.html',
        '!apps/client/public/sql-workers/**/*.js',
        '!apps/stack/public/sql-workers/**/*.js',
        '!apps/developer-console/public/sql-workers/**/*.js',
      ])
  )
    return ['biome.json: review changes to file selection'];
  return [];
}

function unwrap(callee: ts.Expression): ts.Expression {
  let fn = callee;
  for (let i = callee.pos; i < callee.end; i++) {
    if (
      ts.isParenthesizedExpression(fn) ||
      ts.isNonNullExpression(fn) ||
      ts.isAsExpression(fn) ||
      ts.isSatisfiesExpression(fn) ||
      ts.isTypeAssertionExpression(fn)
    )
      fn = fn.expression;
    else return fn;
  }
  throw new Error('Invalid loader expression');
}

function isLoader(callee: ts.Expression): boolean {
  const fn = unwrap(callee);
  if (ts.isIdentifier(fn)) return fn.text === 'require';
  if (fn.kind === ts.SyntaxKind.ImportKeyword) return true;
  if (!ts.isPropertyAccessExpression(fn) && !ts.isElementAccessExpression(fn))
    return false;
  const host = unwrap(fn.expression);
  const member = ts.isPropertyAccessExpression(fn)
    ? fn.name.text
    : ts.isStringLiteralLike(fn.argumentExpression)
      ? fn.argumentExpression.text
      : '';
  if (ts.isMetaProperty(host))
    return ['resolve', 'glob', 'require'].includes(member);
  if (!ts.isIdentifier(host)) return false;
  return ['module.require', 'require.resolve'].includes(
    host.text + '.' + member
  );
}

function loaderReference(node: ts.Node): boolean {
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
    return isLoader(node);
  if (!ts.isIdentifier(node)) return false;
  const parent = node.parent;
  if (node.text === 'createRequire') return true;
  if (
    node.text !== 'require' ||
    ts.isPropertySignature(parent) ||
    (ts.isPropertyAssignment(parent) && parent.name === node)
  )
    return false;
  return !ts.isPropertyAccessExpression(parent) || parent.name !== node;
}

export function dynamicLoads(path: string, source: string): string[] {
  const result: string[] = [];
  if (!/\brequire\b|\bcreateRequire\b|\bimport\s*[(</?.]|\\u/.test(source))
    return result;
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const checked = new Set<ts.Node>();
  walkSyntaxTree(file, (node) => {
    if (ts.isCallExpression(node) && isLoader(node.expression)) {
      checked.add(unwrap(node.expression));
      const argument = node.arguments[0];
      if (!argument || !ts.isStringLiteralLike(argument))
        result.push(path + ' ' + node.getText(file));
    }
    if (!loaderReference(node)) return;
    if (
      ts.isPropertyAccessExpression(node) ||
      ts.isElementAccessExpression(node)
    )
      checked.add(unwrap(node.expression));
    if (!checked.has(node)) result.push(path + ' ' + node.getText(file));
  });
  return result;
}

const REVIEW_EVENTS = new Set([
  'pull_request',
  'pull_request_target',
  'pull_request_review',
  'pull_request_review_comment',
]);

function workflowEvents(on: unknown): readonly string[] {
  if (typeof on === 'string') return [on];
  if (Array.isArray(on))
    return on.filter(
      (event: unknown): event is string => typeof event === 'string'
    );
  return isJson(on) ? Object.keys(on) : [];
}

function readOnly(value: unknown): boolean {
  return (
    isJson(value) &&
    Object.values(value).every((level) => level === 'read' || level === 'none')
  );
}

function passesToken(value: unknown): boolean {
  const parts = String(JSON.stringify(value)).split('${{');
  return parts.slice(1).some((part) => {
    const i = part.indexOf('}');
    const end = i < 0 ? part.length : i + (part[i + 1] === '}' ? 2 : 0);
    return /\bgithub\s*(?:\.\s*token\b|\[|\)|\}\})/i.test(part.slice(0, end));
  });
}

function scopedStep(
  path: string,
  id: string,
  step: unknown,
  index: number
): boolean {
  if (!isJson(step) || typeof step['run'] !== 'string') return false;
  const { env, ...other } = step;
  if (!isJson(env) || env['GH_TOKEN'] !== '${{ github.token }}') return false;
  const remaining = { ...env };
  delete remaining['GH_TOKEN'];
  if (passesToken([remaining, other])) return false;
  return allowedMetadataStep(path, id, step, index);
}

function allowedMetadataStep(
  path: string,
  id: string,
  step: Json,
  index: number
): boolean {
  if (!/^\.github\/workflows\/(verify-pr|ui-quality)\.yml$/.test(path))
    return false;
  if (index === 0) return step['id'] === 'budget';
  if (index !== 1) return false;
  if (path.endsWith('/verify-pr.yml'))
    return id === 'verify-size' && step['id'] === 'size';
  return (
    path.endsWith('/ui-quality.yml') &&
    ((id === 'ui-quality-prepare' && step['id'] === 'demand') ||
      (id === 'ui-quality-comment' && step['id'] === 'comment'))
  );
}

function safeReviewJob(path: string, id: string, job: unknown): boolean {
  if (!isJson(job)) return false;
  const { permissions, steps, ...settings } = job;
  if (passesToken(settings)) return false;
  if (
    permissions !== undefined &&
    !readOnly(permissions) &&
    !trustedComment(path, id, job)
  )
    return false;
  if (steps === undefined) return true;
  return (
    Array.isArray(steps) &&
    steps.every(
      (step: unknown, index: number) =>
        !passesToken(step) || scopedStep(path, id, step, index)
    )
  );
}

function trustedComment(path: string, id: string, job: Json): boolean {
  const permissions = job['permissions'];
  return (
    path === '.github/workflows/ui-quality.yml' &&
    id === 'ui-quality-comment' &&
    job['if'] ===
      "github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && inputs.pr_number != ''" &&
    isJson(permissions) &&
    permissions['actions'] === 'read' &&
    permissions['issues'] === 'write' &&
    Object.keys(permissions).length === 2
  );
}

function reviewAccessErrors(
  path: string,
  settings: Json,
  jobs: unknown
): string[] {
  if (!readOnly(settings['permissions']) || passesToken(settings))
    return [
      path + ' needs explicit read-only permissions and step-scoped tokens',
    ];
  if (!isJson(jobs)) return [path + ' missing jobs'];
  return Object.entries(jobs)
    .filter(([id, job]) => !safeReviewJob(path, id, job))
    .map(([id]) => path + ' unsafe review permissions or token access: ' + id);
}

export function reviewWorkflow(path: string, settings: Json, jobs: unknown) {
  const events = workflowEvents(settings['on']);
  if (path === '.github/workflows/mobile.yml') {
    return {
      events,
      problems: passesToken([settings, jobs])
        ? ['Unexpected mobile token']
        : [],
    };
  }
  if (
    !events.some((event) => REVIEW_EVENTS.has(event)) &&
    path !== '.github/workflows/verify-pr.yml'
  )
    return undefined;
  return { events, problems: reviewAccessErrors(path, settings, jobs) };
}
