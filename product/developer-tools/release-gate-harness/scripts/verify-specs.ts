#!/usr/bin/env bun
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  productSpecFile,
  specFolders,
  specTreeFiles,
} from '@platform/conformance-server/spec-locations';
import { checkSpecs } from '@platform/gherkin-shared/check';
import { parameterTypeRegistryFrom } from '@platform/gherkin-shared/registry';
import { nearDuplicates } from '@platform/gherkin-shared/similarity';
import { specSmells } from '@platform/gherkin-shared/smells';
import { slashPath } from '@platform/os-shared/slash-path';
import { randomWalkViolations } from '@platform/workspace-cli-harness/behavior-tests';
// @io-wall-ok filesystem process
import { workspaceDirectories } from '@platform/workspace-cli-harness/workspace-globs';
import { SPEC_PARAMETER_TYPES } from '@product/test-world-harness/spec-parameter-types';
import { modelShapeProblems } from './model-shape';
import { productRouteFeatures, routeProblems } from './product-routes';
import { campaignProblems, specCampaigns } from './spec-campaigns';
import { captureProblems } from './spec-captures';
import { REPO_ROOT } from './spec-constants';
import { decouplingProblems } from './spec-decoupling';
import { bindingExecutionProblems } from './spec-execution';
import { languageProblems, productVocabulary } from './spec-glossary';
import { specLocationProblems } from './spec-location';
import {
  externalSteps,
  sharedSteps,
  specPackages,
  specsLayoutProblems,
} from './spec-packages';

const strictDuplicates = process.argv.includes('--strict-duplicates');

const SMELLS = {
  maxSteps: 8,
  maxActions: 3,
  journeyDomains: new Set(['journeys']),
  suspectWords: [
    'server',
    'servers',
    'backend',
    'client',
    'clients',
    'harness',
  ],
} as const;

const parameterTypes = parameterTypeRegistryFrom(SPEC_PARAMETER_TYPES);

const packages = specPackages();
const campaigns = specCampaigns(REPO_ROOT);
const campaignDomains = new Set(campaigns.map((campaign) => campaign.domain));
const shared = sharedSteps();
const external = externalSteps(packages);
const specFiles = specTreeFiles(REPO_ROOT).map((path) => ({
  path,
  text: readFileSync(join(REPO_ROOT, path), 'utf8'),
}));
const outsideSpecFiles = workspaceDirectories(REPO_ROOT).flatMap((dir) =>
  [
    ...new Bun.Glob('**/*.{feature,qnt}').scanSync({
      cwd: join(REPO_ROOT, dir),
    }),
  ]
    .map(slashPath)
    .filter((file) => !/(?:^|\/)(?:node_modules|\.cache)\//.test(file))
    .map((file) => ({
      path: `${dir}/${file}`,
      text: readFileSync(join(REPO_ROOT, dir, file), 'utf8'),
    }))
);
const specDomains = new Set(specFolders(REPO_ROOT).map(({ path }) => path));

const documents = new Map(specFiles.map((f) => [f.path, f.text]));
documents.set(
  'docs/BDD.md',
  readFileSync(join(REPO_ROOT, 'docs/BDD.md'), 'utf8')
);
const errors: string[] = [
  ...routeProblems(
    documents.get(productSpecFile(REPO_ROOT, 'product.machine.json')) ?? '',
    documents.get(productSpecFile(REPO_ROOT, 'journeys.yaml')) ?? '',
    documents,
    productRouteFeatures
  ),
  ...specLocationProblems(
    [...specFiles, ...outsideSpecFiles],
    specDomains,
    campaignDomains
  ),
  ...campaignProblems(REPO_ROOT, campaigns),
  ...specsLayoutProblems(packages),
  ...shared.problems,
  ...packages.flatMap((pkg) => pkg.problems),
  ...external.problems,
  ...checkSpecs({
    packages,
    external: external.steps,
    shared: shared.steps,
    parameterTypes,
    allowedImplementationWords: productVocabulary(),
  }),
  ...languageProblems(campaignDomains),
  ...modelShapeProblems(campaignDomains),
  ...packages.flatMap(({ dir }) =>
    ['tests/steps/**/*.{ts,tsx}', 'src/**/*.steps.{ts,tsx}'].flatMap(
      (pattern) =>
        [
          ...new Bun.Glob(pattern).scanSync({ cwd: join(REPO_ROOT, dir) }),
        ].flatMap((file) =>
          bindingExecutionProblems(
            slashPath(join(dir, file)),
            readFileSync(join(REPO_ROOT, dir, file), 'utf8')
          )
        )
    )
  ),
  ...randomWalkViolations(
    packages.flatMap((pkg) =>
      ['src', 'tests'].flatMap((root) =>
        [
          ...new Bun.Glob(`${root}/**/*.test.{ts,tsx}`).scanSync({
            cwd: join(REPO_ROOT, pkg.dir),
          }),
        ]
          .map(slashPath)
          .map((file) => ({
            path: `${pkg.dir}/${file}`,
            text: readFileSync(join(REPO_ROOT, pkg.dir, file), 'utf8'),
          }))
      )
    )
  ),
  ...decouplingProblems(specFiles),
];

const allDefinitions = [
  ...shared.steps,
  ...external.steps,
  ...packages.flatMap((pkg) => pkg.definitions),
];
for (const file of new Set(allDefinitions.map((step) => step.file))) {
  errors.push(
    ...captureProblems(file, readFileSync(join(REPO_ROOT, file), 'utf8'))
  );
}
const duplicates = nearDuplicates(
  allDefinitions,
  (step) => step.text,
  (step) => step.kind
).map(
  (pair) =>
    `near-duplicate wording: "${pair.a.text}" (${pair.a.file}:${String(pair.a.line)}) vs "${pair.b.text}" (${pair.b.file}:${String(pair.b.line)})`
);

const hard = errors;
const uniqueSoft = [...new Set(duplicates)];
const smells = specSmells(
  packages.flatMap((pkg) => pkg.features),
  SMELLS
);

for (const warning of uniqueSoft) console.warn(`warning: ${warning}`);
if (
  hard.length > 0 ||
  smells.length > 0 ||
  (strictDuplicates && uniqueSoft.length > 0)
) {
  console.error('spec verification failed:');
  for (const error of hard) console.error(`  ${error}`);
  if (strictDuplicates)
    for (const error of uniqueSoft) console.error(`  ${error}`);
  for (const smell of smells) console.error(`  smell: ${smell}`);
  process.exit(1);
}

const scenarios = packages.reduce(
  (n, pkg) => n + pkg.features.reduce((m, f) => m + f.scenarios.length, 0),
  0
);
const count = (of: (pkg: (typeof packages)[number]) => readonly unknown[]) =>
  String(packages.reduce((n, pkg) => n + of(pkg).length, 0));
process.stdout.write(
  `ok: ${String(packages.length)} packages, ${String(scenarios)} scenarios, ${count((p) => p.models)} Quint models, ${count((p) => p.decisions)} decision tables, ${count((p) => p.structures)} structures, ${count((p) => p.objectives)} objective files, ${String(allDefinitions.length)} step definitions, ${String(uniqueSoft.length)} wording warnings\n`
);
