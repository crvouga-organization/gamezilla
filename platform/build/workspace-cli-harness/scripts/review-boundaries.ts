import { posix } from 'node:path';
import type { Manifest, ModuleFile } from './package-manifest';
import { sourceImports } from './source-imports';

const contracts = '@product/experience-harness';
const review = '@apps/review-console';
const harness = '@apps/developer-console';
const recording = harness + '/scripts/walkthroughs/';
const director = '@product/walkthrough-harness';
const tooling = new Set([contracts, review, director]);

function touchesReview(owner: string, text: string) {
  return (
    tooling.has(owner) ||
    owner === harness ||
    [
      'scripts/walkthroughs',
      '.cache/walkthroughs',
      'review-harness-ts',
      'walkthrough-harness-ts',
      'experience-harness-ts',
    ].some((path) => text.includes(path))
  );
}

function isRecorder(owner: string, source: string) {
  return owner === director || (owner + '/' + source).startsWith(recording);
}

function dependencies(file: ModuleFile) {
  if (!file.path.endsWith('.css'))
    return sourceImports(file.text, file.path).map((r) => r.specifier);
  return [
    ...file.text.matchAll(
      /(?:@(?:import|source|reference|plugin)\s+|url\(\s*)["']?([^"'\s)]+)/g
    ),
  ].map((m) => m[1] ?? '');
}

export function reviewBoundaryViolations(
  manifest: Manifest,
  modules: readonly ModuleFile[]
) {
  const owner = manifest.name ?? '';
  const violations: string[] = [];
  function check(source: string, specifier: string) {
    const path = specifier.startsWith('.')
      ? '@' +
        posix.normalize(
          posix.join(owner.slice(1), posix.dirname(source), specifier)
        )
      : specifier;
    if (
      forbidden(
        manifest,
        source,
        path,
        specifier.startsWith('.') && !path.startsWith(owner + '/')
      )
    ) {
      violations.push(
        source + ' violates review isolation in ' + owner + ' → ' + specifier
      );
    }
  }
  for (const dep of Object.keys({
    ...manifest.dependencies,
    ...manifest.devDependencies,
  }))
    check('package.json', dep);
  for (const file of modules) {
    if (!touchesReview(owner, file.text)) continue;
    for (const specifier of dependencies(file)) check(file.path, specifier);
  }
  return violations;
}

function isPresentation(path: string) {
  return (
    /^(?:@heroui(?:-pro)?\/|react(?:-dom)?(?:\/|$)|solid-js(?:\/|$)|@solidjs\/)/.test(
      path
    ) || /\.css$/.test(path)
  );
}
function forbidden(
  manifest: Manifest,
  source: string,
  path: string,
  escaped: boolean
) {
  const owner = manifest.name ?? '';
  const workspace = path.match(/^@(?:apps|pkgs|libs)\/[^/]+/)?.[0];
  if (owner === review) return escaped || blockedReviewImport(path, workspace);
  if (owner === contracts)
    return (
      isPresentation(path) || escaped || !!(workspace && workspace !== owner)
    );
  if (isRecorder(owner, source))
    return isPresentation(path) || workspace === review;
  return otherPackage(manifest, workspace, path);
}
function otherPackage(
  manifest: Manifest,
  workspace: string | undefined,
  path: string
) {
  if (workspace === review) return true;
  if (manifest.category === 'harness') return false;
  return (
    /(?:^|[/@])\.cache\/walkthroughs(?:\/|$)/.test(path) ||
    path.startsWith(recording) ||
    !!(workspace && tooling.has(workspace))
  );
}
function blockedReviewImport(path: string, workspace: string | undefined) {
  return (
    !!(workspace && workspace !== review && workspace !== contracts) ||
    (workspace === contracts &&
      path !== contracts &&
      ![
        contracts + '/contracts',
        contracts + '/guide',
        contracts + '/input-contracts',
      ].includes(path)) ||
    /^(@solidjs\/|solid-js|\/)/.test(path)
  );
}
