import { identityInput } from '@libs/product-brand-shared-ts/identity-input';
import fixture from '@libs/product-identity/fixtures/verification-identity.json' with {
  type: 'json',
};
import {
  parseIdentityConfiguration,
  parseProductIdentity,
} from '@libs/product-identity-shared-ts/identity-schema';
import { BRAND_VISUALS } from '@libs/ui-identity-harness-ts/artwork';

export function materializedIdentity(
  raw: string | undefined,
  fixtureMode: boolean
) {
  const input = fixtureMode
    ? parseIdentityConfiguration(fixture)
    : identityInput(raw);
  return parseProductIdentity({
    ...input,
    brand: { ...input.brand, ...BRAND_VISUALS },
  });
}
