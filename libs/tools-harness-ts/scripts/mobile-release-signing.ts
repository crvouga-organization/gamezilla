// @io-wall-ok filesystem process clock

import { createPrivateKey, X509Certificate } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AppleClient } from './mobile-release-asc-check';
import { MOBILE_VALIDATORS } from './mobile-release-config';
import {
  generateStrongPassword,
  line,
  prompter,
  runExec,
  signingVaultDir,
} from './mobile-release-setup-io';

function openssl(args: string[], password?: string) {
  const result = runExec(
    ['openssl', ...args],
    password === undefined ? {} : { stdin: password + '\n' }
  );
  if (!result.ok)
    throw new Error(
      'OpenSSL ' +
        args[0] +
        ' failed. Check the certificate, private key and password.'
    );
  return result.stdout;
}

export function inspectDistribution(path: string, password: string) {
  const args = ['pkcs12', '-in', path, '-passin', 'stdin'];
  const cert = new X509Certificate(
    openssl([...args, '-clcerts', '-nokeys'], password)
  );
  const key = createPrivateKey(
    openssl([...args, '-nocerts', '-nodes'], password)
  );
  const teamId = cert.subject.match(/^OU=([A-Z0-9]{10})$/m)?.[1];
  if (
    !teamId ||
    !/^CN=(Apple Distribution|iPhone Distribution):/m.test(cert.subject) ||
    !cert.checkPrivateKey(key) ||
    Date.parse(cert.validTo) <= Date.now() ||
    Date.parse(cert.validFrom) > Date.now()
  ) {
    throw new Error(
      'Expected an unexpired Apple Distribution certificate and matching private key.'
    );
  }
  return { teamId, cert };
}

export async function distribution(
  apple: AppleClient,
  namespace: string,
  prefix: string
) {
  let path: string;
  let password: string;
  line(
    '\n3. Distribution signing · https://developer.apple.com/account/resources/certificates/list'
  );
  const existing = await prompter.confirm(
    'Use an existing Apple Distribution .p12?',
    false
  );
  if (existing) {
    path = await prompter.existingFile('Path to the .p12');
    password = await prompter.readHidden('Certificate password (hidden): ');
  } else {
    ({ path, password } = await createDistribution(apple, namespace));
  }
  const { teamId, cert } = inspectDistribution(path, password);
  if (existing) {
    const records = await apple.list(
      'certificates?filter[serialNumber]=' +
        encodeURIComponent(cert.serialNumber)
    );
    if (
      !records.some(
        (record) =>
          record.attributes['certificateContent'] ===
          cert.raw.toString('base64')
      )
    ) {
      throw new Error(
        'This certificate was not found on the selected Apple team. Check the .p12 or select another team key.'
      );
    }
  }
  line('Certificate team ' + teamId + ' · expires ' + cert.validTo);
  if (teamId !== prefix) {
    line(
      'App ID prefix differs from certificate team. Check Membership at https://developer.apple.com/account'
    );
    if (
      (await prompter.validated('Team ID', MOBILE_VALIDATORS.appleTeamId)) !==
      teamId
    )
      throw new Error('Certificate team mismatch.');
  }
  return { teamId, password, p12: readFileSync(path).toString('base64') };
}

async function createDistribution(apple: AppleClient, namespace: string) {
  const vault = mkdtempSync(join(signingVaultDir(namespace), 'ios-'));
  const key = join(vault, 'distribution.key');
  const csr = join(vault, 'distribution.csr');
  line('Private signing backup directory: ' + vault);
  openssl([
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
    '/CN=' + namespace + ' Distribution',
  ]);
  chmodSync(key, 0o600);
  let cer: string;
  if (
    await prompter.confirm(
      'Create one new Apple Distribution certificate using the API? No certificates will be revoked.'
    )
  ) {
    try {
      const result = await apple.create('certificates', {
        certificateType: 'DISTRIBUTION',
        csrContent: readFileSync(csr, 'utf8'),
      });
      const content = result.attributes['certificateContent'];
      if (typeof content !== 'string')
        throw new Error('Missing certificate content');
      cer = join(vault, 'distribution.cer');
      writeFileSync(cer, Buffer.from(content, 'base64'), { mode: 0o600 });
    } catch (error) {
      line(
        'Check Apple for an existing certificate before trying again. The private key and CSR remain in ' +
          vault
      );
      throw error;
    }
  } else {
    line(
      'In Certificates, choose + → Apple Distribution. Upload ' +
        csr +
        ' and download the .cer.'
    );
    cer = await prompter.existingFile('Downloaded .cer path');
  }
  return packageCertificate(vault, key, cer);
}

function packageCertificate(vault: string, key: string, cer: string) {
  const pem = join(vault, 'distribution.pem');
  openssl(['x509', '-inform', 'DER', '-in', cer, '-out', pem]);
  const path = join(vault, 'distribution.p12');
  const password = generateStrongPassword();
  openssl(
    [
      'pkcs12',
      '-export',
      '-inkey',
      key,
      '-in',
      pem,
      '-out',
      path,
      '-passout',
      'stdin',
    ],
    password
  );
  chmodSync(path, 0o600);
  writeFileSync(join(vault, 'password.txt'), password + '\n', {
    mode: 0o600,
  });
  line(
    'Keep the .p12 and password.txt in this private directory secure. Reuse them if setup is interrupted.'
  );
  return { path, password };
}
