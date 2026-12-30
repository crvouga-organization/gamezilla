// @io-wall-ok random
import { expect, test } from 'bun:test';
import { generateKeyPairSync } from 'node:crypto';
import { requireRecord } from './checked-json';
import { decodeBaselineLog, encodeBaselineLog } from './storybook-baseline-log';
import { openEvidence, sealEvidence } from './storybook-evidence-crypto';

const keys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

test('export logs reveal no trace content and require the recipient private key', () => {
  const trace = 'synthetic trace with a credential-like accidental value';
  const encrypted = sealEvidence(trace, keys.publicKey);
  expect(decodeBaselineLog(encrypted)).not.toContain(trace);
  expect(openEvidence(encrypted, keys.privateKey)).toBe(trace);
  expect(() => openEvidence(encrypted, keys.publicKey)).toThrow();
});

test('authenticated encryption rejects tampered evidence before decoding', () => {
  const encrypted = sealEvidence('record', keys.publicKey);
  const envelope = requireRecord(
    JSON.parse(decodeBaselineLog(encrypted)),
    'evidence envelope'
  );
  const tampered = { ...envelope, tag: Buffer.alloc(16).toString('base64') };
  expect(() =>
    openEvidence(encodeBaselineLog(JSON.stringify(tampered)), keys.privateKey)
  ).toThrow();
});
