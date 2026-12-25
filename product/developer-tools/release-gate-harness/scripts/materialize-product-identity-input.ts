import { identityInput } from '@product/product-brand-shared/identity-input';
import {
  parseIdentityConfiguration,
  parseProductIdentity,
} from '@product/product-identity-shared/identity-schema';
import fixture from '@product/product-identity-shared-neutral/fixtures/verification-identity.json' with {
  type: 'json',
};
import { BRAND_VISUALS } from '@product/ui-identity-harness/artwork';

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
