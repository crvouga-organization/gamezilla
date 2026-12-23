import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { version } from '@apps/product-client-ts/package.json';
import { webOrigin } from '@libs/product-identity-shared-ts/brand-hosts';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import {
  artifactDigest,
  artifactManifest,
  materializedFiles,
} from '@pkgs/vite-workspace-resolver-server-ts/artifact-protection';
import type { Plugin } from 'vite';
import { cachedLinguiMacro } from './cached-lingui-macro';
import { assertDistBuiltFor, sealReleaseDist } from './dist-commit';
import {
  installMobileUpdate,
  packageMobileUpdate,
  prepareMobileUpdate,
} from './mobile-update';
import { assertPublicPages } from './public-pages';
import { writeDistHeaders } from './release-headers';

const COMMIT = '0123456789abcdef0123456789abcdef01234567';

function dist(script: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'dist-commit-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), `<!-- ${COMMIT} -->`);
  writeFileSync(join(dir, 'assets/root.js'), script);
  writeFileSync(join(dir, 'sw.js'), 'initial worker');
  mkdirSync(join(dir, '.vite'));
  writeFileSync(join(dir, '.vite/manifest.json'), 'private build graph');
  writeFileSync(
    join(dir, 'artifact-provenance.json'),
    artifactManifest(materializedFiles(dir), COMMIT, 'build')
  );
  return dir;
}

test('a deploy takes only a bundle built for its commit', () => {
  const built = dist(`bootBrowserBugReports({build:"${COMMIT}"})`);
  const generic = dist('bootBrowserBugReports({build:"unknown"})');
  try {
    expect(() => assertDistBuiltFor(built, COMMIT)).not.toThrow();
    expect(() => assertDistBuiltFor(generic, COMMIT)).toThrow(
      `VITE_COMMIT_HASH=${COMMIT}`
    );
  } finally {
    removeTree(built);
    removeTree(generic);
  }
});

function readManifestChecksum(manifest: unknown): string {
  if (typeof manifest !== 'object' || manifest === null) return '';
  if (!('checksum' in manifest)) return '';
  return typeof manifest.checksum === 'string' ? manifest.checksum : '';
}

test('a mobile update identifies the native release and checksums the exact archive', async () => {
  const mobile = dist(COMMIT);
  const web = dist(COMMIT);
  try {
    await packageMobileUpdate(mobile, web, COMMIT);
    const manifest: unknown = await Bun.file(
      join(web, 'mobile-update', version + '.json')
    ).json();
    const manifestChecksum = readManifestChecksum(manifest);
    const zip = Bun.file(
      join(web, 'assets', 'mobile-' + manifestChecksum + '.zip')
    );
    const checksum = createHash('sha256')
      .update(await zip.bytes())
      .digest('hex');
    expect(manifest).toEqual({
      version: version + '+' + COMMIT,
      url: webOrigin() + '/assets/mobile-' + checksum + '.zip',
      checksum,
    });
    expect(await zip.exists()).toBe(true);
    const prepared = await prepareMobileUpdate(mobile, COMMIT);
    const stagedWeb = dist(COMMIT);
    try {
      const installed = installMobileUpdate(prepared, stagedWeb);
      expect(installed.archive.sha256).toBe(checksum);
      expect(readFileSync(join(stagedWeb, installed.archive.path))).toEqual(
        readFileSync(join(web, 'assets', 'mobile-' + checksum + '.zip'))
      );
      expect(
        readFileSync(join(stagedWeb, installed.descriptor.path), 'utf8')
      ).toBe(
        readFileSync(join(web, 'mobile-update', version + '.json'), 'utf8')
      );
    } finally {
      removeTree(stagedWeb);
    }
    const entries = await new Bun.Archive(await zip.bytes()).files();
    const payload = ['assets/root.js', 'index.html', 'sw.js'];
    expect([...entries.keys()].sort()).toEqual(
      ['artifact-provenance.json', ...payload].sort()
    );
    const files = payload.map((path) => ({
      path,
      sha256: artifactDigest(readFileSync(join(mobile, path))),
    }));
    for (const file of files) {
      const entry = entries.get(file.path);
      if (!entry) throw new Error('Missing mobile entry ' + file.path);
      expect(artifactDigest(await entry.bytes())).toBe(file.sha256);
    }
    expect(await entries.get('artifact-provenance.json')?.text()).toBe(
      artifactManifest(files, COMMIT, 'build')
    );
  } finally {
    removeTree(mobile);
    removeTree(web);
  }
});

test('production rejects missing documents, app fallbacks and placeholder contacts', () => {
  const built = dist(COMMIT);
  const brand = {
    domain: 'games.tld',
    securityContact: 'mailto:legal@games.tld',
  };
  try {
    expect(() =>
      assertPublicPages(built, {
        ...brand,
        securityContact: 'mailto:legal@games.example',
      })
    ).toThrow('public domain and contact');
    expect(() => assertPublicPages(built, brand)).toThrow('privacy.html');
    writeFileSync(
      join(built, 'privacy.html'),
      '<script src="app.js"></script>'
    );
    expect(() => assertPublicPages(built, brand)).toThrow(
      'Invalid production page'
    );
  } finally {
    removeTree(built);
  }
});

test('a stray script or altered public worker cannot provide proof of the release commit', () => {
  const built = dist(COMMIT);
  const stale = dist('unknown');
  try {
    writeFileSync(join(stale, 'unused.js'), COMMIT);
    expect(() => assertDistBuiltFor(stale, COMMIT)).toThrow();
    writeFileSync(join(built, 'sw.js'), 'replacement');
    expect(() => assertDistBuiltFor(built, COMMIT)).toThrow();
  } finally {
    removeTree(built);
    removeTree(stale);
  }
});

test('equal mobile payloads produce identical zip bytes despite timestamps', async () => {
  const mobile = dist(COMMIT);
  const web = dist(COMMIT);
  try {
    await packageMobileUpdate(mobile, web, COMMIT);
    utimesSync(join(mobile, 'assets/root.js'), 1_700_000_000, 1_700_000_000);
    await packageMobileUpdate(mobile, web, COMMIT);
    expect(
      readdirSync(join(web, 'assets')).filter((file) => file.endsWith('.zip'))
    ).toHaveLength(1);
  } finally {
    removeTree(mobile);
    removeTree(web);
  }
});

function prepareReleaseHeaders(built: string) {
  const unregister = 'navigator.serviceWorker.getRegistrations();';
  writeFileSync(
    join(built, 'unregister.html'),
    '<script>' + unregister + '</script>'
  );
  writeFileSync(
    join(built, 'artifact-provenance.json'),
    artifactManifest(materializedFiles(built), COMMIT, 'build')
  );
  const original = assertDistBuiltFor(built, COMMIT);
  const generated = writeDistHeaders(built, 'https://api.example.test', {
    applePrefix: '0123456789',
    playCertificates: new Array<string>(32).fill('AB').join(':'),
  });
  const headers = readFileSync(join(built, '_headers'), 'utf8');
  expect(headers).toContain('/.well-known/apple-app-site-association');
  expect(headers.split('/unregister.html')[1]).toContain(
    createHash('sha256').update(unregister).digest('base64')
  );
  expect(headers).toContain('https://api.example.test');
  expect(generated.map((file) => file.path).sort()).toEqual([
    '.well-known/apple-app-site-association',
    '.well-known/assetlinks.json',
    '_headers',
  ]);
  return { original, generated };
}

test('the release seal binds each generated file to its verified input', async () => {
  const built = dist(COMMIT);
  const source = dist(COMMIT);
  try {
    const { original, generated } = prepareReleaseHeaders(built);
    const mobile = await packageMobileUpdate(source, built, COMMIT);
    const seal = () =>
      sealReleaseDist(built, COMMIT, {
        original,
        generated,
        mobile,
      });
    const text = artifactManifest(materializedFiles(built), COMMIT, 'release');
    expect(seal()).toBe(artifactDigest(text));
    expect(
      readFileSync(join(built, 'artifact-provenance.json'), 'utf8')
    ).toEqual(text);
    writeFileSync(
      join(built, 'artifact-provenance.json'),
      artifactManifest(original, COMMIT, 'build')
    );
    for (const path of [
      mobile.archive.path,
      mobile.descriptor.path,
      ...generated.map((file) => file.path),
    ]) {
      const file = join(built, path);
      const bytes = readFileSync(file);
      writeFileSync(file, 'replaced');
      expect(seal).toThrow('Release additions changed');
      writeFileSync(file, bytes);
    }
    writeFileSync(join(built, 'unexpected.js'), 'unexpected');
    expect(seal).toThrow('Unexpected file');
    writeFileSync(join(built, 'sw.js'), 'updated');
    expect(seal).toThrow('changed during packaging');
  } finally {
    removeTree(built);
    removeTree(source);
  }
});

test('release additions cannot overwrite existing bundle files', () => {
  const built = dist(COMMIT);
  try {
    const path = join(built, '_headers');
    writeFileSync(path, 'pre-existing');
    expect(() =>
      writeDistHeaders(built, 'https://api.example.test', {})
    ).toThrow('EEXIST');
    expect(readFileSync(path, 'utf8')).toBe('pre-existing');
  } finally {
    removeTree(built);
  }
});

function linguiHandlerOf(
  plugin: Plugin
): (
  code: string,
  id: string
) => Promise<{ code: string; map: unknown } | null> {
  const hook: unknown = plugin.transform;
  if (
    typeof hook !== 'object' ||
    hook === null ||
    !('handler' in hook) ||
    typeof hook.handler !== 'function'
  ) {
    throw new Error('Expected object transform hook');
  }
  const fn = hook.handler;
  return (code, id) =>
    Promise.resolve(Reflect.apply(fn, undefined, [code, id]));
}

function resolveViteConfig(
  plugin: Plugin,
  command: 'build' | 'serve',
  sourcemap: boolean
): void {
  const hook: unknown = plugin.configResolved;
  if (typeof hook === 'function') {
    Reflect.apply(hook, undefined, [{ command, build: { sourcemap } }]);
  }
}

test('cachedLinguiMacro reuses transformed output across no-sourcemap builds and skips cache in serve mode', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'cached-lingui-test-'));
  const sampleMap = { version: 3, mappings: '', sources: [], names: [] };
  try {
    let calls = 0;
    const base: Plugin = {
      name: 'lingui-macro',
      transform: {
        handler(code: string) {
          calls++;
          return Promise.resolve({
            code: `compiled:${code}`,
            map: sampleMap,
          });
        },
      },
    };
    const first = cachedLinguiMacro(base, cacheDir);
    resolveViteConfig(first, 'build', false);
    const out1 = await linguiHandlerOf(first)('hello', '/repo/a.tsx?v=1');
    expect(out1?.code).toBe('compiled:hello');
    expect(calls).toBe(1);
    expect(readdirSync(cacheDir)).toHaveLength(1);

    const second = cachedLinguiMacro(base, cacheDir);
    resolveViteConfig(second, 'build', false);
    const out2 = await linguiHandlerOf(second)('hello', '/repo/a.tsx?v=2');
    expect(out2).toEqual({ code: 'compiled:hello', map: null });
    expect(calls).toBe(1);

    const out3 = await linguiHandlerOf(second)('updated', '/repo/a.tsx?v=3');
    expect(out3?.code).toBe('compiled:updated');
    expect(calls).toBe(2);
    expect(readdirSync(cacheDir)).toHaveLength(1);

    const dev = cachedLinguiMacro(base, cacheDir);
    resolveViteConfig(dev, 'serve', false);
    const devOut = await linguiHandlerOf(dev)('hello', '/repo/a.tsx');
    expect(devOut?.map).toEqual(sampleMap);
    expect(calls).toBe(3);
  } finally {
    removeTree(cacheDir);
  }
});
