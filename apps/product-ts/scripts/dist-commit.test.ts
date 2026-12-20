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
import { assertDistBuiltFor, sealReleaseDist } from './dist-commit';
import { packageMobileUpdate } from './mobile-update';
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

test('a mobile update identifies the native release and checksums the exact archive', async () => {
  const mobile = dist(COMMIT);
  const web = dist(COMMIT);
  try {
    await packageMobileUpdate(mobile, web, COMMIT);
    const manifest = await Bun.file(
      join(web, 'mobile-update', version + '.json')
    ).json();
    const zip = Bun.file(
      join(web, 'assets', 'mobile-' + manifest.checksum + '.zip')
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
    expect(() => assertPublicPages(built, brand)).toThrow('play.html');
    writeFileSync(join(built, 'play.html'), '<script src="app.js"></script>');
    expect(() => assertPublicPages(built, brand)).toThrow(
      'Invalid production page'
    );
  } finally {
    removeTree(built);
  }
});

test('the standalone play site excludes online controls and app scripts', async () => {
  const { localDocument } = await import('./local-play-release');
  const html = localDocument(
    '<a href="https://www.games.tld/play">Play</a><a href="/more/account">Open Account</a></nav>',
    'games.tld'
  );
  expect(html).toContain('https://play.games.tld/play');
  expect(html).not.toContain('/more/account');
  for (const snippet of [
    '<form>',
    '<script src="/boot.js"></script>',
    '<button data-online-choice>',
    '<iframe>',
  ]) {
    expect(() => localDocument(snippet, 'games.tld')).toThrow(
      'Unexpected online content'
    );
  }
});

test('local play notices distinguish online accounts and direct parents to the monitored inbox', async () => {
  const { localDocument } = await import('./local-play-release');
  const source =
    '<main><h1>Privacy Policy</h1><p>Effective today</p><h2>Information we use</h2><p>Main app data</p><h2>Contact</h2>\n<p>For privacy requests, contact <a href="mailto:privacy@games.tld">privacy@games.tld</a>. For other questions or if you cannot reach us there, contact <a href="mailto:other@games.tld">other@games.tld</a>.</p></main>';
  const operator = 'Alex Example\n1 Test Road\nExample City, US\n+12025550123';
  const page = localDocument(source, 'games.tld', operator);
  for (const line of operator.split('\n')) expect(page).toContain(line);
  expect(page).not.toContain('%OPERATOR');
  expect(() => localDocument(source, 'games.tld')).toThrow();
  expect(() =>
    localDocument(source, 'games.tld', operator.replace('Alex', '<img>'))
  ).toThrow();
  expect(() =>
    localDocument(source, 'games.tld', operator.slice(0, -10))
  ).toThrow();
  expect(page).toContain('Playing on this device');
  expect(page).toContain('IP address');
  expect(page).toContain('link from an ad');
  expect(page).toContain('there is no local play account to delete');
  expect(page).toMatch(
    /<section aria-labelledby="local-play">[\s\S]*?<address>[\s\S]*?<\/section>\s*<hr>\s*<section aria-labelledby="main-app">/
  );
  expect(page).toMatch(
    /<h2 id="main-app">[\s\S]*?<h3>Information we use<\/h3><p>Main app data<\/p>\s*<\/section>\s*<h2>Contact<\/h2>/
  );
  expect(page).toContain('mailto:privacy@games.tld');
  expect(page).not.toContain('other@games.tld');
  expect(() => localDocument(source, 'different.tld', operator)).toThrow();
  expect(() =>
    localDocument('<h1>Privacy</h1>', 'games.tld', operator)
  ).toThrow();
});

test('local play explains how to request main app deletion without offering account controls', async () => {
  const { localDocument } = await import('./local-play-release');
  const page = localDocument(
    `<main><h1>Delete your account</h1>
<p>You can request deletion here without installing the app. Opening this page does not delete anything.</p>
<ol><li><a href="/more/account">Open Account</a> in your browser and sign in.</li></ol>
<h2>Contact</h2><a href="mailto:privacy@games.tld">privacy@games.tld</a></main>`,
    'games.tld',
    'Alex Example\n1 Test Road\nExample City, US\n+12025550123'
  );
  expect(page).not.toContain('request deletion here');
  expect(page).not.toContain('/more/account');
  expect(page).toContain('Opening this page does not delete anything');
  expect(page).toContain('Open Account in the main app and sign in');
  expect(page).toContain('mailto:privacy@games.tld');
});

test('local play rejects HTML fallbacks for chess modules and missing page types', async () => {
  const { checkContentType } = await import('./local-play-response');
  checkContentType('/local-chess.js', 'text/javascript; charset=utf-8');
  checkContentType('/sw.js', 'text/html', 404);
  checkContentType('/privacy', 'text/html; charset=utf-8');
  expect(() => checkContentType('/local-chess.js', 'text/html')).toThrow();
  expect(() => checkContentType('/play', null)).toThrow();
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
