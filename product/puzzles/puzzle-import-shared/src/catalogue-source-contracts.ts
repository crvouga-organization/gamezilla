import type { BlobRef } from '@platform/sync-engine-results-shared/blob-ref';
import { blobField } from '@platform/sync-engine-results-shared/blob-ref';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { SYNC_ENGINE_OPERATIONS } from '@platform/sync-engine-shared/tables';
import * as z from 'zod';
import {
  CATALOGUE_SOURCE_CONTENT_TYPE,
  CATALOGUE_SOURCE_MAX_BYTES,
} from './catalogue-load';
import {
  catalogueSourceKeySchema,
  savedCatalogueSourceSchema,
} from './source-storage';

const CATALOGUE_SOURCE_STALE_MS = 5 * 60 * 1000;

export const catalogueSource = defineQuery({
  name: 'puzzleCatalogueSource',
  params: z.object({ key: catalogueSourceKeySchema }),
  sampleParams: { key: 'sample' },
  result: savedCatalogueSourceSchema.nullable(),
  staleAfterMs: CATALOGUE_SOURCE_STALE_MS,
  sources: [SYNC_ENGINE_OPERATIONS],
  entryChannel: (_params, ctx) => [`user:${ctx.actorId}`],
});

export const uploadCatalogueSource = defineMutation({
  name: 'uploadCatalogueSource',
  execution: 'server',
  args: z.object({
    key: catalogueSourceKeySchema,
    filename: z.string().min(1).max(255),
    file: z.custom<BlobRef>().superRefine(
      blobField({
        maxBytes: CATALOGUE_SOURCE_MAX_BYTES,
        contentTypes: [CATALOGUE_SOURCE_CONTENT_TYPE],
      })
    ),
  }),
  result: savedCatalogueSourceSchema,
  requiresOnline: true,
  serializeBy: ({ key }) => `catalogue-source:${key}`,
});
