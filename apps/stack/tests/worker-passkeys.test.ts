import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createPasskeyKeychainEmulator } from '@platform/sign-in-inhouse-server/passkey-keychain-emulator';
import type * as Verifier from '@platform/sign-in-inhouse-server/passkey-verifier';
import type { PasskeyCreationOptions } from '@platform/sign-in-inhouse-shared/passkey-ceremony';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';
import { splitWorkerModules } from '../scripts/split-worker';

const PACKAGE_DIR = join(import.meta.dir, '..');
const REPO_ROOT = join(PACKAGE_DIR, '../..');
const OUT_DIR = join(PACKAGE_DIR, '.cache/worker-passkeys');
const ORIGIN = 'https://app.example';
const PARTY = { rpId: 'app.example', rpName: 'Example', origin: ORIGIN };
const ES256 = -7;
const CHALLENGE = 'YS1jaGFsbGVuZ2U';
const CREATION: PasskeyCreationOptions = {
  challenge: CHALLENGE,
  rp: { id: PARTY.rpId, name: PARTY.rpName },
  user: { id: 'cGxheWVy', name: 'Ada', displayName: 'Ada' },
  pubKeyCredParams: [{ type: 'public-key', alg: ES256 }],
  timeout: 60_000,
  attestation: 'none',
  authenticatorSelection: {
    residentKey: 'required',
    requireResidentKey: true,
    userVerification: 'required',
  },
};

function isVerifier(value: unknown): value is typeof Verifier {
  return (
    typeof value === 'object' &&
    value !== null &&
    'verifyAttestation' in value &&
    'verifyAssertion' in value
  );
}

test('the worker checks passkeys without the code that trusts certificates', async () => {
  const metafile = await splitWorkerModules({
    entry: Bun.resolveSync(
      '@platform/sign-in-inhouse-server/passkey-verifier',
      PACKAGE_DIR
    ),
    outdir: OUT_DIR,
    absWorkingDir: REPO_ROOT,
  });
  const inputs = Object.values(metafile.outputs).flatMap((output) =>
    Object.keys(output.inputs)
  );
  expect(inputs.join('\n')).toContain('verifyRegistrationResponse');
  expect(inputs.join('\n')).not.toMatch(/@peculiar\/(?:x509|asn1-android)\//);

  const loaded: unknown = await import(
    pathToFileURL(join(OUT_DIR, 'worker.js')).href
  );
  if (!isVerifier(loaded)) throw new Error('no passkey verifier was built');
  const keychain = createPasskeyKeychainEmulator(createHarnessIds(1).createId);
  const register = (mischief = {}) =>
    loaded.verifyAttestation({
      party: PARTY,
      challenge: CHALLENGE,
      attestation: keychain.attest(CREATION, ORIGIN, mischief),
      algorithms: [ES256],
    });

  expect(await register({ certificate: true })).toBeNull();
  expect(await register({ origin: 'https://evil.example' })).toBeNull();
  const kept = await register();
  if (kept === null) throw new Error('an honest passkey was refused');

  const signIn = (mischief = {}) =>
    loaded.verifyAssertion({
      party: PARTY,
      challenge: CHALLENGE,
      assertion: keychain.prove(
        {
          challenge: CHALLENGE,
          rpId: PARTY.rpId,
          timeout: 60_000,
          userVerification: 'required',
          allowCredentials: [],
        },
        ORIGIN,
        mischief
      ),
      passkey: { ...kept, userId: 'ada' },
    });
  expect(await signIn()).toEqual({ signCount: 0 });
  expect(await signIn({ challenge: 'b3RoZXI' })).toBeNull();
  expect(await signIn({ origin: 'https://evil.example' })).toBeNull();
}, 60_000);
