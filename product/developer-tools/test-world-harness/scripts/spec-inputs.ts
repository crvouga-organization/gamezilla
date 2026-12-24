// @io-wall-ok filesystem process

import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { productSpecFile } from '@platform/conformance-server/spec-locations';
import { renameReplacing } from '@platform/fs-server/rename-replacing';
import { readWorkspaces } from '@platform/fs-server/workspaces';
import { slashPath } from '@platform/os-shared/slash-path';
import { quintImportPaths } from '@platform/quint-shared/imports';
import { isJsonRecord } from '../src/json-shapes';
import {
  offlineWorkerSource,
  productRouteFeatures,
} from '../src/product-journey';
import { packageSpecUnits } from './replay-plans';
import { partsOf, type SpecUnit } from './spec-parts';
import { packageSpecs } from './spec-sources';

export function specSourceClosure(path: string): Record<string, string> {
  const files: Record<string, string> = {};
  const pending = [path];
  for (const next of pending) {
    if (Object.hasOwn(files, next)) continue;
    const source = readFileSync(next, 'utf8');
    files[next] = createHash('sha256').update(source).digest('hex');
    if (!next.endsWith('.qnt')) continue;
    for (const from of quintImportPaths(source)) {
      const imported = resolve(dirname(next), from);
      pending.push(imported.endsWith('.qnt') ? imported : `${imported}.qnt`);
    }
  }
  return files;
}

export function specInputManifest(
  units: readonly SpecUnit[],
  root: string
): string {
  const files = new Map<string, string>();
  for (const unit of units)
    for (const [path, hash] of Object.entries(specSourceClosure(unit.path)))
      files.set(slashPath(relative(root, path)), hash);
  if (
    Object.values(productRouteFeatures).some((feature) => files.has(feature))
  ) {
    const sources = [
      productSpecFile(root, 'journeys.yaml'),
      productSpecFile(root, 'product.machine.json'),
    ];
    if (
      files.has(
        productRouteFeatures[
          'Opening offline and updating keep an app to return to'
        ]
      )
    )
      sources.push(offlineWorkerSource);
    for (const source of sources)
      files.set(
        source,
        createHash('sha256')
          .update(readFileSync(join(root, source)))
          .digest('hex')
      );
  }
  return JSON.stringify({
    units: units.map((unit) => ({
      path: slashPath(relative(root, unit.path)),
      slice: unit.slice,
      variants: unit.variants,
    })),
    files: Object.fromEntries(
      [...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    ),
  });
}

export function writeSpecInputs(root: string): void {
  for (const workspace of readWorkspaces(root))
    writePackageInputs(workspace.directory, root);
}

function writePackageInputs(dir: string, root: string): void {
  const values = packageInputValues(dir, root);
  const inputs = join(dir, '.cache/spec-inputs');
  if (Object.keys(values).length === 0) return;
  mkdirSync(inputs, { recursive: true });
  for (const [file, value] of Object.entries(values))
    writeChanged(join(inputs, file), value);
}

export function specInputProblems(dir: string, root: string): string[] {
  return Object.entries(packageInputValues(dir, root)).flatMap(
    ([file, value]) => {
      const path = join(dir, '.cache/spec-inputs', file);
      return existsSync(path) && readFileSync(path, 'utf8') === value
        ? []
        : [
            `${slashPath(relative(root, path))} is missing or stale; run bun spec:inputs`,
          ];
    }
  );
}

function specPartsCount(manifest: {
  readonly [key: string]: unknown;
}): number | undefined {
  const parts = manifest['specParts'];
  return typeof parts === 'number' ? parts : undefined;
}

function packageInputValues(dir: string, root: string): Record<string, string> {
  const manifest: unknown = JSON.parse(
    readFileSync(join(dir, 'package.json'), 'utf8')
  );
  const count = isJsonRecord(manifest) ? specPartsCount(manifest) : undefined;
  if (!count) return {};
  const paths = packageSpecs(dir, root);
  const units = packageSpecUnits(dir, paths, count);
  const parts = partsOf(units, count);
  const values: Record<string, string> = {};
  for (let index = 0; index < count; index++)
    values[`part-${index}.json`] = specInputManifest(
      present(parts[index], 'parts[index]'),
      root
    );
  values['models.json'] = specInputManifest(
    units.filter(
      (unit) => unit.path.endsWith('.qnt') && (unit.slice?.index ?? 0) === 0
    ),
    root
  );
  return values;
}

function writeChanged(path: string, value: string): void {
  if (existsSync(path) && readFileSync(path, 'utf8') === value) return;
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, value);
    renameReplacing(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

if (import.meta.main) {
  const root = process.argv[2] === '--root' ? process.argv[3] : undefined;
  writeSpecInputs(root ?? resolve(import.meta.dirname, '../../../..'));
}
