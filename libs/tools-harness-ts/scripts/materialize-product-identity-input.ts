import {
  identityInput,
  resolveIdentity,
} from '@libs/product-brand-shared-ts/identity-input';
import fixture from '@libs/product-identity/fixtures/verification-identity.json' with {
  type: 'json',
};

export function materializedIdentity(
  raw: string | undefined,
  fixtureMode: boolean
) {
  return fixtureMode ? resolveIdentity(fixture) : identityInput(raw);
}
