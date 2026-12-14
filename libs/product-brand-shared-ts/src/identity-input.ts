import {
  type IdentityConfiguration,
  parseIdentityConfiguration,
} from '@libs/product-identity-shared-ts/identity-schema';

export function identityInput(
  value: string | undefined
): IdentityConfiguration {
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
  return parseIdentityConfiguration(parsed);
}

export function requireConfiguredIdentity(
  value: string | undefined,
  loaded: IdentityConfiguration
): void {
  const desired = identityInput(value);
  if (
    JSON.stringify(desired) !==
    JSON.stringify(parseIdentityConfiguration(loaded))
  )
    throw new Error(
      'Build identity differs from external configuration; run identity:configure before deployment'
    );
}

export function configuredIdentity(
  injected: string | undefined,
  repository: () => string | undefined
): IdentityConfiguration {
  const value =
    injected === undefined || injected.trim() === '' ? repository() : injected;
  return identityInput(value);
}
