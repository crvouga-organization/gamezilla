// @io-wall-ok filesystem
import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

export const ARTIFACT_ORIGIN = 'urn:uuid:9bd0b75d-0e0c-4e71-9781-0e037a78ef49';
const NOTICE =
  'Copyright (c) 2026 Chris Vouga. First-party code: all rights reserved; third-party licenses apply.';

export function artifactDigest(content: string | Uint8Array): string {
  return createHash('sha256').update(content).digest('hex');
}

const MANIFEST = 'artifact-provenance.json';

export function materializedFiles(dir: string) {
  if (!lstatSync(dir).isDirectory()) throw new Error('Invalid build directory');
  const files = [];
  for (const name of readdirSync(dir, {
    recursive: true,
    encoding: 'utf8',
  }).sort()) {
    const path = join(dir, name);
    const stat = lstatSync(path);
    if (stat.isDirectory()) continue;
    if (!stat.isFile() || stat.nlink !== 1 || /[\r\n]/.test(name))
      throw new Error('Invalid build output: ' + name);
    if (name !== MANIFEST)
      files.push({
        path: name.replaceAll('\\', '/'),
        sha256: artifactDigest(readFileSync(path)),
      });
  }
  return files;
}

type Files = ReturnType<typeof materializedFiles>;
export function artifactManifest(
  files: Files,
  commit: string,
  scope: 'bundle' | 'build' | 'release'
) {
  return (
    JSON.stringify(
      {
        schemaVersion: 1,
        origin: ARTIFACT_ORIGIN,
        algorithm: 'sha256',
        commit,
        scope,
        files,
      },
      null,
      2
    ) + '\n'
  );
}

function sealBuild(dir: string, expected: Files, commit: string) {
  const files = materializedFiles(dir);
  const actual = new Map(files.map((file) => [file.path, file.sha256]));
  if (
    !expected.length ||
    expected.some((file) => actual.get(file.path) !== file.sha256)
  )
    throw new Error('Bundle changed before build completion');
  writeFileSync(join(dir, MANIFEST), artifactManifest(files, commit, 'build'));
}

export function artifactProtection(): Plugin {
  let commit = '';
  let expected: Files = [];

  return {
    name: 'artifact-protection',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      const value: unknown = config.env['VITE_COMMIT_HASH'];
      commit = typeof value === 'string' ? value : '';
    },
    writeBundle: {
      order: 'post',
      handler(options) {
        if (!options.dir) throw new Error('Expected a build directory');
        sealBuild(options.dir, expected, commit);
      },
    },
    config: () => ({ build: { sourcemap: false } }),
    transformIndexHtml: {
      order: 'post',
      handler: () => [
        {
          tag: 'meta',
          attrs: { name: 'artifact-origin', content: ARTIFACT_ORIGIN },
          injectTo: 'head',
        },
      ],
    },
    augmentChunkHash: () => `${ARTIFACT_ORIGIN};${NOTICE};marker-v1`,
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const files = Object.keys(bundle)
          .sort()
          .map((path) => {
            const output = bundle[path];
            if (!output) throw new Error(`Missing build output: ${path}`);
            if (output.type === 'chunk') {
              const digest = artifactDigest(output.code);
              output.code = `/*! Origin: ${ARTIFACT_ORIGIN}; content-sha256: ${digest}. ${NOTICE} */\n${output.code}`;
            }
            const content =
              output.type === 'chunk' ? output.code : output.source;
            return { path, sha256: artifactDigest(content) };
          });
        expected = files;
        this.emitFile({
          type: 'asset',
          fileName: MANIFEST,
          source: artifactManifest(files, commit, 'bundle'),
        });
      },
    },
  };
}
