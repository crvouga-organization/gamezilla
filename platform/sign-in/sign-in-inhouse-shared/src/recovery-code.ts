import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { assert } from '@platform/assert-shared/singleton';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const GROUP_LENGTH = 5;
const CODE_LENGTH = 25;
const CODE = new RegExp(`^[${ALPHABET}]{${String(CODE_LENGTH)}}$`);

export function normalizeRecoveryCode(raw: string): string | null {
  const code = raw
    .toUpperCase()
    .replaceAll(/[\s-]/g, '')
    .replaceAll('O', '0')
    .replaceAll(/[IL]/g, '1');
  return CODE.test(code) ? code : null;
}

function letterFor(byte: number): string {
  assert.positive(ALPHABET.length, 'a recovery code needs an alphabet');
  return ALPHABET.charAt(byte % ALPHABET.length);
}

export function recoveryCodeFrom(entropy: readonly string[]): string {
  assert.ok(
    entropy.length > 1 && new Set(entropy).size === entropy.length,
    'a recovery code needs more than one unguessable value'
  );
  const letters = [...sha256(utf8ToBytes(entropy.join('\0')))]
    .slice(0, CODE_LENGTH)
    .map(letterFor)
    .join('');
  return (
    letters.match(new RegExp(`.{${String(GROUP_LENGTH)}}`, 'g')) ?? []
  ).join('-');
}
