import { identityInput } from '@product/brand-shared/identity-input';
import fixture from '@product/identity-data/fixtures/verification-identity.json' with {
  type: 'json',
};
import {
  parseIdentityConfiguration,
  parseProductIdentity,
} from '@product/identity-shared/identity-schema';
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
