// @io-wall-ok filesystem random clock
import { createPrivateKey, randomBytes, X509Certificate } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { command } from '@pkgs/os-server-ts/setup-command';
import { SetupError } from '@pkgs/os-server-ts/tool-form';
import type { AppleClient } from './mobile-release-asc-check';
import type { Project } from './mobile-release-setup-io';

export function backup(p: Project, team: string) {
  return join(p.vault, 'ios-' + team);
}
async function generate(p: Project, apple: AppleClient, team: string) {
  p.prepareVault();
  const output = backup(p, team) + '.p12';
  if (existsSync(output) || existsSync(backup(p, team) + '.password'))
    throw new SetupError(
      'An existing signing backup was found. Choose reuse or supply a certificate.'
    );
  const dir = mkdtempSync(join(p.vault, 'request-'));
  const key = join(dir, 'distribution.key');
  const csr = join(dir, 'request.csr');
  await openssl([
    'req',
    '-new',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    key,
    '-out',
    csr,
    '-subj',
    '/CN=' + p.identity.namespace + ' Distribution',
  ]);
  chmodSync(key, 0o600);
  const record = await apple.create('certificates', {
    certificateType: 'DISTRIBUTION',
    csrContent: readFileSync(csr, 'utf8'),
  });
  const content = record.attributes['certificateContent'];
  if (typeof content !== 'string')
    throw new SetupError(
      'Check the certificate in Apple Developer before retrying.'
    );
  const cert = new X509Certificate(Buffer.from(content, 'base64'));
  const pem = join(dir, 'distribution.pem');
  writeFileSync(pem, cert.toString(), { mode: 0o600 });
  const password = randomBytes(24).toString('hex');
  await openssl(
    [
      'pkcs12',
      '-export',
      '-inkey',
      key,
      '-in',
      pem,
      '-out',
      output,
      '-passout',
      'stdin',
    ],
    password + '\n'
  );
  chmodSync(output, 0o600);
  writeFileSync(backup(p, team) + '.password', password + '\n', {
    mode: 0o600,
    flag: 'wx',
  });
  removeTree(dir);
  return { bytes: readFileSync(output), password };
}

export async function signing(
  p: Project,
  apple: AppleClient,
  team: string,
  source: 'reuse' | 'generate' | { bytes: Buffer; password: string }
) {
  const { bytes, password } =
    source === 'generate'
      ? await generate(p, apple, team)
      : source === 'reuse'
        ? {
            bytes: readFileSync(backup(p, team) + '.p12'),
            password: readFileSync(
              backup(p, team) + '.password',
              'utf8'
            ).trimEnd(),
          }
        : source;
  if (!password || /[\r\n\0]/.test(password))
    throw new SetupError('Supply the certificate password.');
  const inspect = (flags: string[]) =>
    command(['openssl', 'pkcs12', '-passin', 'env:CERT_PASS', ...flags], {
      input: bytes,
      env: { CERT_PASS: password },
      failure: 'Check the .p12 file, password and OpenSSL version.',
    });
  const cert = new X509Certificate(await inspect(['-clcerts', '-nokeys']));
  const key = createPrivateKey(await inspect(['-nocerts', '-nodes']));
  checkCertificate(cert, key, team);
  if (source !== 'generate') {
    const records = await apple.list(
      'certificates?filter[serialNumber]=' +
        encodeURIComponent(cert.serialNumber.replace(/^0+(?=.)/, ''))
    );
    if (
      !records.some(
        (row) =>
          row.attributes['certificateContent'] === cert.raw.toString('base64')
      )
    )
      throw new SetupError('Certificate is missing on this Apple team.');
  }
  return {
    IOS_DISTRIBUTION_P12_B64: bytes.toString('base64'),
    IOS_P12_PASSWORD: password,
  };
}

const openssl = (args: string[], input = '') =>
  command(['openssl', ...args], {
    input,
    failure:
      'OpenSSL failed. Check the private signing directory before retrying.',
  });

function checkCertificate(
  cert: X509Certificate,
  key: ReturnType<typeof createPrivateKey>,
  team: string
) {
  if (
    !cert.checkPrivateKey(key) ||
    !/^CN=(Apple Distribution|iPhone Distribution):/m.test(cert.subject) ||
    cert.subject.match(/^OU=([A-Z0-9]{10})$/m)?.[1] !== team ||
    Date.parse(cert.validTo) <= Date.now() ||
    Date.parse(cert.validFrom) > Date.now()
  )
    throw new SetupError(
      'Expected a current distribution certificate and key for the selected team.'
    );
}
