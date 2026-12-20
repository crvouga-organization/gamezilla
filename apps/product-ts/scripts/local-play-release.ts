// @io-wall-ok filesystem process
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRODUCT } from '@libs/product-identity-shared-ts/product-identity';
import { assertDistBuiltFor } from './dist-commit';
import { assertPublicPages } from './public-pages';

const files = [
  'play.html',
  'local-chess.html',
  'local-chess.js',
  'chess-license.txt',
  'privacy.html',
  'terms.html',
  'delete-account.html',
  'pwa/favicon-196.png',
  'pwa/manifest-icon-512.maskable.png',
];

const headers = `/*
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
  X-Content-Type-Options: nosniff
  Cache-Control: no-store
`;

function operatorNotice(template: string, operator: string, email: string) {
  const lines = operator
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim());
  const [name, street, region, phone] = lines;
  if (
    lines.length !== 4 ||
    !name ||
    !street ||
    !region ||
    !phone ||
    lines.some((line) => /[<>&"%]/.test(line)) ||
    !/^\+[1-9]\d{6,14}$/.test(phone)
  )
    throw new Error(
      'Expected operator name, street, region and international phone on separate lines'
    );
  return template
    .replace('%OPERATOR_NAME%', () => name)
    .replace('%OPERATOR_STREET%', () => street)
    .replace('%OPERATOR_REGION%', () => region)
    .replace('%OPERATOR_PHONE%', () => phone)
    .replaceAll('%PRIVACY_EMAIL%', () => email);
}

function scopeNotice(html: string, domain: string, operator: string): string {
  const appBody = /(?<=<\/h1>)[\s\S]+?(?=<h2>Contact<\/h2>)/;
  const body = appBody.exec(html)?.[0];
  if (!body) throw new Error('Missing local play notice contact section');
  const contact = 'privacy@' + domain;
  if (!html.includes('href="mailto:' + contact + '"'))
    throw new Error('Unexpected local play privacy contact');
  const template = readFileSync(
    join(
      import.meta.dirname,
      '../../../pkgs/ui-shell-client-ts/src/local-play-notice.html'
    ),
    'utf8'
  ).trim();
  const appInformation = body
    .replace(/<\/?h2>/g, (heading) => heading.replace('2', '3'))
    .replace(
      'You can request deletion here without installing the app.',
      'You can request deletion in the main app using a web browser.'
    );
  const notice = operatorNotice(template, operator, contact).replace(
    '%APP_INFORMATION%',
    () => appInformation
  );
  const document = html
    .replace(appBody, () => notice)
    .replace(
      / For other questions or if you cannot reach us there, contact <a href="[^"]+">[^<]+<\/a>\./g,
      ''
    );
  if (
    !notice.includes(appInformation) ||
    !document.includes(notice) ||
    [...document.matchAll(/mailto:([^"]+)/g)].some(
      (match) => match[1] !== contact
    )
  )
    throw new Error('Unexpected local play notice');
  return document;
}

export function localDocument(
  html: string,
  domain: string,
  operator?: string
): string {
  const page = html
    .replaceAll('https://www.' + domain + '/', 'https://play.' + domain + '/')
    .replace(
      /<a href="\/more\/account">Open Account<\/a> in your browser/g,
      'Open Account in the main app'
    )
    .replace(/<a href="\/more\/account">Open Account<\/a>/g, '');
  if (
    /data-online-choice|\/more\/account|<form\b|<iframe\b|<script\b(?! type="module" src="\/local-chess\.js"><\/script>)/i.test(
      page
    )
  )
    throw new Error('Unexpected online content in local release');
  if (operator !== undefined) return scopeNotice(page, domain, operator);
  if (/<h2>Contact<\/h2>/.test(page))
    throw new Error('Missing operator contact');
  return page;
}

export function buildLocalPlay(
  dist: string,
  parent: string,
  commit: string,
  operator: string
): string {
  if (!/^[a-f0-9]{40}$/.test(commit))
    throw new Error('Expected a full release commit');
  assertDistBuiltFor(dist, commit);
  assertPublicPages(dist, PRODUCT.brand);
  const assets = files.map((file) => {
    const data = readFileSync(join(dist, file));
    if (!data.length) throw new Error('Missing content for ' + file);
    return {
      file,
      data: file.endsWith('.html')
        ? localDocument(
            data.toString(),
            PRODUCT.brand.domain,
            file === 'play.html' || file === 'local-chess.html'
              ? undefined
              : operator
          )
        : data,
    };
  });
  mkdirSync(parent, { recursive: true });
  const output = mkdtempSync(join(parent, 'local-play-'));
  mkdirSync(join(output, 'pwa'));
  for (const { file, data } of assets) {
    writeFileSync(join(output, file), data);
    if (file === 'play.html') writeFileSync(join(output, 'index.html'), data);
  }
  writeFileSync(join(output, '_headers'), headers);
  writeFileSync(
    join(output, '404.html'),
    readFileSync(
      join(
        import.meta.dirname,
        '../../../pkgs/ui-shell-client-ts/src/local-play-404.html'
      )
    )
  );
  return output;
}

if (import.meta.main) {
  const path = process.argv[3];
  if (!path)
    throw new Error('Supply the approved public operator contact file');
  process.stdout.write(
    buildLocalPlay(
      'dist',
      '.cache',
      process.argv[2] ?? '',
      readFileSync(path, 'utf8')
    ) + '\n'
  );
}
