// @io-wall-ok filesystem
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  artifactDigest,
  artifactManifest,
  materializedFiles,
} from '@product/app-shell-vite-server/artifact-protection';

const MANIFEST = 'artifact-provenance.json';

export function assertDistBuiltFor(
  dist: string,
  commitHash: string,
  scope: 'build' | 'release' = 'build'
) {
  const files = materializedFiles(dist);
  const expected = artifactManifest(files, commitHash, scope);
  if (
    /^[0-9a-f]{40}$/.test(commitHash) &&
    files.some((file) => file.path === 'index.html') &&
    files.some(
      (file) =>
        file.path.startsWith('assets/') &&
        file.path.endsWith('.js') &&
        readFileSync(join(dist, file.path), 'utf8').includes(commitHash)
    ) &&
    readFileSync(join(dist, MANIFEST), 'utf8') === expected
  )
    return files;
  throw new Error(
    `product-worker: ${dist} was not built for ${commitHash}; build it with VITE_COMMIT_HASH=${commitHash}, as the Release workflow does`
  );
}

type Files = ReturnType<typeof materializedFiles>;
type MobilePackage = Awaited<
  ReturnType<typeof import('./mobile-update').packageMobileUpdate>
>;

export function sealReleaseDist(
  dist: string,
  commit: string,
  {
    original,
    generated,
    mobile,
  }: { original: Files; generated: Files; mobile: MobilePackage }
) {
  const files = materializedFiles(dist);
  const actual = new Map(files.map((file) => [file.path, file.sha256]));
  if (
    readFileSync(join(dist, MANIFEST), 'utf8') !==
      artifactManifest(original, commit, 'build') ||
    original.some((file) => actual.get(file.path) !== file.sha256)
  )
    throw new Error('Verified bundle changed during packaging');
  const expected = [
    ...original,
    ...generated,
    mobile.archive,
    mobile.descriptor,
  ];
  if (
    mobile.commit !== commit ||
    !generated.some((file) => file.path === '_headers') ||
    expected.some((file) => actual.get(file.path) !== file.sha256)
  )
    throw new Error('Release additions changed during packaging');
  if (
    new Set(expected.map((file) => file.path)).size !== expected.length ||
    expected.length !== files.length
  )
    throw new Error('Unexpected file during packaging');
  const manifest = artifactManifest(files, commit, 'release');
  writeFileSync(join(dist, MANIFEST), manifest);
  return artifactDigest(manifest);
}
