import { identityInput } from '@libs/product-brand-shared-ts/identity-input';
import fixture from '@libs/product-identity/fixtures/verification-identity.json' with {
  type: 'json',
};
import {
  parseIdentityConfiguration,
  parseProductIdentity,
} from '@libs/product-identity-shared-ts/identity-schema';
import { APP_ICON_SVG } from '@pkgs/ui-root-shared-ts/app-icon';
import { COLOR_PALETTE } from '@pkgs/ui-root-shared-ts/color-palette';

export function materializedIdentity(
  raw: string | undefined,
  fixtureMode: boolean
) {
  const input = fixtureMode
    ? parseIdentityConfiguration(fixture)
    : identityInput(raw);
  return parseProductIdentity({
    ...input,
    brand: {
      ...input.brand,
      markSvg: APP_ICON_SVG,
      backgroundColor: COLOR_PALETTE.background,
    },
  });
}
