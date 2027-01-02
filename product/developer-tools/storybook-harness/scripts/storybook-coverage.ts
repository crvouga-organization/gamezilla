// @io-wall-ok filesystem process

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { posix, relative as relativePath, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceCategory,
  workspaceOwner,
  workspaceTier,
} from '@platform/fs-server/workspaces';
import { slashPath } from '@platform/os-shared/slash-path';
import { isComponentPackage } from '@product/ui-quality-shared/component-packages';
import ts from 'typescript';
import { isStorybookSource } from '../storybook/entrypoints';
import { visualScenarios } from '../storybook/scenarios';
import {
  type IndexedStory,
  indexedStoryEntries,
  storyContract,
  storyExportErrors,
} from './storybook-contracts';
import {
  affectedStories,
  componentTargets,
  dependency,
  lazyImports,
  moduleId,
  previewImpactTargets,
  publicBindings,
  reExports,
  storyReachability,
  testingEntrypoint,
} from './storybook-graph';
import { manifestErrors } from './storybook-manifests';
import {
  componentModule,
  components,
  files,
  imports,
  resolveComponentImport,
  source,
} from './storybook-source';

const root = slashPath(findWorkspaceRoot(import.meta.dirname));
const harness = 'product/developer-tools/storybook-harness/';
const workspaces = readWorkspaces(root);
const ownerOf = workspaceOwner(workspaces, root);
const libraryFiles = workspaces
  .filter((workspace) => workspaceTier(workspace) !== 'apps')
  .flatMap(({ directory }) => files(slashPath(directory)));
const all = [
  ...libraryFiles,
  ...workspaces
    .filter((workspace) => workspaceTier(workspace) === 'apps')
    .flatMap(({ directory }) => files(slashPath(directory))),
].filter((f) => /\.[cm]?tsx?$/.test(f));
const parsed = all
  .filter((f) => componentModule(f.slice(root.length + 1)) !== null)
  .map((f) => ({ path: f.slice(root.length + 1), ast: source(f) }));
const targets = componentTargets(root);
const binding = publicBindings(parsed, targets);
const parsedSources = new Map(
  parsed.map(({ path, ast }) => [resolve(root, path), ast])
);
const clientNames = workspaces
  .filter((workspace) => workspaceCategory(workspace) === 'client')
  .map(({ name }) => name);
function isClientSource(file: string): boolean {
  const workspace = ownerOf(file);
  return (
    workspace !== undefined &&
    workspaceCategory(workspace) === 'client' &&
    file.startsWith(slashPath(resolve(workspace.directory, 'src')) + '/')
  );
}
function referencesClient(text: string): boolean {
  return (
    /storybook|\.example|\/fixtures\//.test(text) ||
    clientNames.some((name) => text.includes(name + '/'))
  );
}
const astCache = new Map(parsedSources);
const references = all
  .filter(
    (f) =>
      parsedSources.has(f) ||
      isClientSource(f) ||
      referencesClient(readFileSync(f, 'utf8'))
  )
  .flatMap((f) => {
    const ast = astCache.get(f) ?? source(f);
    astCache.set(f, ast);
    return [...imports(ast), ...lazyImports(ast)].map((i) => ({
      ...binding(f.slice(root.length + 1), i),
      originalModule: i.module,
      path: f.slice(root.length + 1),
    }));
  });
const stories = all.filter(
  (f) => isClientSource(f) && f.endsWith('.stories.tsx')
);
const indexedStories = indexedStoryEntries(
  JSON.parse(
    readFileSync(resolve(root, harness, '.cache/storybook/index.json'), 'utf8')
  ),
  harness
);
const errors = manifestErrors(resolve(root, harness, '.cache/storybook'));
const edges = new Map<string, Set<string>>();
const privateSourceOwners = [
  'platform/ui/ui-client',
  'product/play/game-ui-client',
  'product/play/game-board-ui-client',
  'product/spaces/space-setup-client',
  'product/spaces/space-ui-client',
].map((path) => ownerOf(path));
const singleEntryOwners = [
  '@platform/ui-client',
  '@platform/ui-command-client',
  '@platform/ui-inspection-client',
  '@platform/ui-markdown-client',
  '@platform/ui-catalog-client',
  '@platform/ui-devtools-client',
  '@product/chess-board-client',
  '@product/collab-ui-client',
  '@product/feedback-client',
];

for (const ref of references) {
  const from = moduleId(ref.path);
  const names = edges.get(from) ?? new Set<string>();
  names.add(ref.module);
  edges.set(from, names);
}
const reached = storyReachability(
  stories.map((f) => f.slice(root.length + 1)),
  edges
);
type Reference = (typeof references)[number];
function storyCoverage(module: string, refs: Reference[]) {
  return {
    fixtures: refs.filter((ref) => ref.path.endsWith('.example.tsx')),
    coverage: (reached.get(module) ?? []).map((path) => resolve(root, path)),
  };
}
function indexedCoverage(coverage: string[]) {
  const paths = new Set(
    coverage.map((path) => slashPath(relativePath(root, path)))
  );
  return indexedStories.filter((entry) => paths.has(entry.importPath));
}
function componentTests(refs: Reference[]): string[] {
  return refs
    .filter((ref) => ref.path.includes('/tests/'))
    .map((ref) => ref.path);
}

function componentConsumers(refs: Reference[]): string[] {
  return refs
    .filter(
      (ref) =>
        !ref.path.endsWith('.stories.tsx') &&
        !ref.path.endsWith('.example.tsx') &&
        !ref.path.includes('/storybook/') &&
        !ref.path.includes('/tests/')
    )
    .map((ref) => ref.path);
}

type ComponentCoverageState = {
  coverage: string[];
  indexed: IndexedStory[];
  documented: boolean;
};

function isComponentSource(path: string): boolean {
  const owner = ownerOf(path);
  return (
    owner !== undefined &&
    isComponentPackage({ name: owner.name, tier: workspaceTier(owner) })
  );
}

function reportComponentGaps(
  path: string,
  name: string,
  state: ComponentCoverageState
): void {
  const required = isComponentSource(path) || name.endsWith('ScreenView');
  const provider = name.endsWith('Provider');
  if (required && !state.coverage.length && !provider)
    errors.push(
      `${path}: ${name} is exported but has no story. Import the production component in a CSF story or fixture.`
    );
  if (state.coverage.length && !state.indexed.length)
    errors.push(
      `${path}: ${name} has source stories but no usable Storybook index entry. Rebuild Storybook and fix the CSF exports.`
    );
  if (required && !state.documented && !provider)
    errors.push(
      `${path}: document ${name}'s purpose and contract with source JSDoc.`
    );
}

function requireComponentModule(path: string): string {
  const module = componentModule(path);
  if (module === null) throw new Error(`No component module for ${path}`);
  return module;
}

function componentEntry(path: string, ast: ts.SourceFile, name: string) {
  const module = requireComponentModule(path);
  const refs = references.filter(
    (ref) => ref.module === module && ref.name === name
  );
  const { fixtures, coverage } = storyCoverage(module, refs);
  const tests = componentTests(refs);
  const declaration = ast.statements.find(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === name
  );
  const docs = documentation(ast, declaration);
  const indexed = indexedCoverage(coverage);
  reportComponentGaps(path, name, {
    coverage,
    indexed,
    documented: docs,
  });
  return {
    name,
    category: indexed[0]?.title.split('/')[0] ?? 'Context',
    storyIds: indexed.map((story) => story.id),
    module,
    implementation: path,
    fixtures: fixtures.map((fixture) => fixture.path),
    stories: coverage.map((story) => story.slice(root.length + 1)),
    tests: coverage.length
      ? [...new Set([...tests, `${harness}tests/storybook/stories.checks.ts`])]
      : tests,
    consumers: componentConsumers(refs),
    documented: docs,
  };
}

function isDocumentationComment(comment: string): boolean {
  return (
    comment.startsWith('/**') &&
    !comment.includes('@jsxImportSource') &&
    comment.length > 20
  );
}

function hasDeclarationJsDoc(
  ast: ts.SourceFile,
  declaration: ts.Node | undefined
): boolean {
  const comments = declaration ? ts.getJSDocCommentsAndTags(declaration) : [];
  return comments.some(
    (comment) => comment.getText(ast).replace(/\s/g, '').length > 12
  );
}

function hasDocumentationComment(text: string): boolean {
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    false,
    ts.LanguageVariant.JSX,
    text
  );
  for (let scanned = 0; scanned <= text.length; scanned++) {
    const token = scanner.scan();
    if (token === ts.SyntaxKind.EndOfFileToken) return false;
    if (
      token === ts.SyntaxKind.MultiLineCommentTrivia &&
      isDocumentationComment(scanner.getTokenText())
    )
      return true;
  }
  throw new RangeError('documentation scan exceeded the source length');
}

function documentation(
  ast: ts.SourceFile,
  declaration: ts.Node | undefined
): boolean {
  return (
    hasDeclarationJsDoc(ast, declaration) || hasDocumentationComment(ast.text)
  );
}
const entries = parsed.flatMap(({ path, ast }) =>
  components(ast).map((name) => componentEntry(path, ast, name))
);
const contracts = stories.map((story) => {
  const contract = storyContract(story);
  const relative = story.slice(root.length + 1);
  const implementation =
    contract.component &&
    resolveComponentImport(relative, contract.component.module);
  const production = entries.find(
    (entry) =>
      entry.module === implementation && entry.name === contract.component?.name
  );
  if (!production)
    errors.push(
      `${relative}: CSF component must reference an exported production component, never a demonstration implementation.`
    );
  else if (posix.dirname(relative) !== posix.dirname(production.implementation))
    errors.push(
      `${relative}: colocate this story with ${production.implementation}, and its component styles.`
    );
  return { path: relative, exports: contract.exports };
});
errors.push(...storyExportErrors(contracts, indexedStories));
for (const ref of references) {
  if (isStorybookSource(ref.path)) continue;
  const internalPackage = privateSourceOwners.find(
    (owner) =>
      owner !== undefined &&
      (ref.originalModule.includes('/' + owner.path + '/src/') ||
        ref.originalModule.includes('/' + posix.basename(owner.path) + '/src/'))
  );
  if (internalPackage !== undefined)
    errors.push(
      `${ref.path}: use the supported public ${internalPackage.name} module exports`
    );
  if (
    singleEntryOwners.some(
      (name) =>
        ref.originalModule.startsWith(name + '/') &&
        ref.originalModule.slice(name.length + 1).includes('/')
    ) &&
    !testingEntrypoint(ref.path, ref.originalModule, targets)
  )
    errors.push(
      `${ref.path}: ${ref.originalModule} bypasses the public component entrypoint. Import the component's single module name instead.`
    );
  if (
    /storybook|\/fixtures\/|\.(example|stories)(?:\.[cm]?tsx?)?$/.test(
      ref.module
    )
  )
    errors.push(
      `${ref.path}: ${ref.module} leaks preview infrastructure into production`
    );
}
for (const file of libraryFiles)
  if (file.includes('/baselines/') && file.endsWith('.png'))
    errors.push(
      `${file.slice(root.length + 1)}: stored screenshot reference. Stories are not compared against pictures; remove it and assert what the story must show in its play function.`
    );
const report = {
  components: entries,
  storyFiles: stories.length,
  visualScenarios: indexedStories.flatMap((story) => visualScenarios(story))
    .length,
  errors,
};
const out = resolve(root, harness, '.cache');
mkdirSync(out, { recursive: true });
const { values } = parseArgs({
  options: { 'changed-list': { type: 'string' } },
});
function buildImpactReached(): Map<string, string[]> {
  const impactEdges = new Map<string, Set<string>>();
  const link = (from: string, to: string) => {
    const names = impactEdges.get(from) ?? new Set<string>();
    names.add(to);
    impactEdges.set(from, names);
  };
  for (const ref of references) {
    const from = moduleId(ref.path);
    link(from, ref.module);
    link(from, dependency(ref.path, ref.originalModule, targets));
  }
  for (const file of all) {
    if (!astCache.has(file) && !file.includes('/storybook/')) continue;
    const rel = file.slice(root.length + 1);
    const ast = astCache.get(file) ?? source(file);
    const from = moduleId(rel);
    if (!astCache.has(file)) {
      for (const item of [...imports(ast), ...lazyImports(ast)]) {
        link(from, binding(rel, item).module);
        link(from, dependency(rel, item.module, targets));
      }
    }
    for (const spec of reExports(ast))
      link(from, dependency(rel, spec, targets));
    for (const target of previewImpactTargets(rel, ast.text))
      link(from, target);
  }
  return storyReachability(
    stories.map((f) => f.slice(root.length + 1)),
    impactEdges
  );
}

if (values['changed-list']) {
  const changes = readFileSync(values['changed-list'], 'utf8')
    .split('\0')
    .filter(Boolean);
  writeFileSync(
    resolve(out, 'affected-stories.nul'),
    affectedStories(changes, buildImpactReached()).join('\0')
  );
}
writeFileSync(
  resolve(out, 'storybook-coverage.json'),
  `${JSON.stringify(report, null, 2)}\n`
);
writeFileSync(
  resolve(out, 'storybook-coverage.md'),
  `# Storybook coverage\n\n${entries.length} component exports; ${stories.length} story files.\n\n| Category | Component | Implementation | Stories | Tests | Source JSDoc |\n| --- | --- | --- | --- | --- | --- |\n${entries.map((entry) => `| ${entry.category} | ${entry.name} | ${entry.implementation} | ${entry.storyIds.length} | ${entry.tests.length} | ${entry.documented ? 'yes' : 'no'} |`).join('\n')}\n\n${errors.join('\n')}\n`
);
process.stdout.write(
  `${entries.length} UI exports, ${stories.length} story files, ${report.visualScenarios} scenarios, ${errors.length} violations\n`
);
for (const error of errors) console.error(error);
if (errors.length) process.exitCode = 1;
