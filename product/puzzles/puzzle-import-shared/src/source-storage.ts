import { GAME_PLATFORM_NAMESPACE } from '@product/game-matchmaking-shared/durable-names';
import * as z from 'zod';

export const CATALOGUE_UPLOAD_MAX_CHUNKS = 100_000;

function catalogueSourcePrefix(key: string): string {
  return `shared/${GAME_PLATFORM_NAMESPACE}/${key}/`;
}

export function catalogueSourceFilePrefix(key: string, fileId: string): string {
  return `${catalogueSourcePrefix(key)}${fileId}/`;
}

export function catalogueSourcePartKey(
  key: string,
  fileId: string,
  part: number
): string {
  return `${catalogueSourceFilePrefix(key, fileId)}${String(part)}.csv`;
}

export function savedCatalogueSourceKey(key: string): string {
  return `${catalogueSourcePrefix(key)}source.json`;
}

export const catalogueSourceKeySchema = z.string().regex(/^[a-z0-9-]{1,40}$/);
export const catalogueSourceIdSchema = z.string().regex(/^[a-zA-Z0-9-]{1,80}$/);
export const catalogueNamespaceSchema = z
  .string()
  .regex(/^(?:[a-z0-9-]{1,40}\/)?$/);

export const savedCatalogueSourceSchema = z.object({
  id: catalogueSourceIdSchema,
  filename: z.string().min(1).max(255),
  chunks: z.number().int().min(1).max(CATALOGUE_UPLOAD_MAX_CHUNKS),
});
export type SavedCatalogueSource = z.infer<typeof savedCatalogueSourceSchema>;
