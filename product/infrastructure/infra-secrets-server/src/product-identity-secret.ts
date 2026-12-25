import { Secret } from '@product/infra-secrets-shared/secret';
import { identityInput } from '@product/product-brand-shared/identity-input';

export const PRODUCT_IDENTITY_JSON = new Secret({
  name: 'PRODUCT_IDENTITY_JSON',
  optional: true,
  hint: 'Validated identity JSON: brand, stable namespace and external registrations. Optional shared override for the repository variable; never commit values.',
  async validate({ secretValue }) {
    identityInput(secretValue);
  },
});
