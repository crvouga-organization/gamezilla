import type { ProductIdentity } from './identity-schema.ts';
import { IDENTITY } from './identity-values.ts';

type TechnicalIdentity = Pick<ProductIdentity, 'technical'>;

const PART = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function technicalName(
  parts: readonly string[],
  identity: TechnicalIdentity = IDENTITY
): string {
  for (const part of parts)
    if (!PART.test(part))
      throw new Error(`technical name part "${part}" is not lower-kebab-case`);
  return [identity.technical.namespace, ...parts].join('-');
}

export function technicalKey(
  key: string,
  separator: '.' | ':' | '_' = '.',
  identity: TechnicalIdentity = IDENTITY
): string {
  return `${identity.technical.namespace}${separator}${key}`;
}

export function serviceName(
  component:
    | 'server'
    | 'client'
    | 'room-server'
    | 'synthetic-population-worker',
  identity: TechnicalIdentity = IDENTITY
): string {
  return technicalName([component], identity);
}
