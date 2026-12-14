import {
  type ProductIdentity,
  parseProductIdentity,
} from '@libs/product-identity-shared-ts/identity-schema';
import { APP_ICON_SVG } from '@pkgs/ui-root-shared-ts/app-icon';
import { COLOR_PALETTE } from '@pkgs/ui-root-shared-ts/color-palette';

// Old repository variables may still carry artwork. Resolve it before validation
// so a new release and its deployment check always use the same revision.
export function resolveIdentity(input: unknown): ProductIdentity {
  if (
    typeof input !== 'object' ||
    !input ||
    !('brand' in input) ||
    typeof input.brand !== 'object' ||
    !input.brand ||
    Array.isArray(input.brand)
  )
    return parseProductIdentity(input);
  return parseProductIdentity({
    ...input,
    brand: {
      ...input.brand,
      markSvg: APP_ICON_SVG,
      backgroundColor: COLOR_PALETTE.background,
    },
  });
}

export function identityInput(value: string | undefined): ProductIdentity {
  if (value === undefined || value.trim() === '')
    throw new Error(
      'PRODUCT_IDENTITY_JSON is required from external configuration; set the GitHub repository variable before identity:configure'
    );
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error('PRODUCT_IDENTITY_JSON must contain a valid JSON document');
  }
  return resolveIdentity(parsed);
}

export function requireConfiguredIdentity(
  value: string | undefined,
  loaded: ProductIdentity
): void {
  const desired = identityInput(value);
  if (JSON.stringify(desired) !== JSON.stringify(loaded))
    throw new Error(
      'Build identity differs from external configuration; run identity:configure before deployment'
    );
}

export function configuredIdentity(
  injected: string | undefined,
  repository: () => string | undefined
): ProductIdentity {
  const value =
    injected === undefined || injected.trim() === '' ? repository() : injected;
  return identityInput(value);
}
