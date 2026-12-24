import { indexFingerprintName } from '@platform/db-schema-shared/index-fingerprint';

export const USERNAME_NORM_UNIQUE_INDEX = indexFingerprintName(
  'profile',
  ['username_norm'],
  true
);

export const USERNAME_TAKEN_CONSTRAINT_ERROR = {
  code: 'USERNAME_TAKEN',
  message: 'Username is taken.',
} as const;
