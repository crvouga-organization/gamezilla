export const SCHEMA_EPOCH = 12;
export const VERSION_STRIDE = 1_000;

export function getLocalSchemaTargetVersion(
  schemaEpoch: number = SCHEMA_EPOCH
): number {
  return schemaEpoch * VERSION_STRIDE;
}
