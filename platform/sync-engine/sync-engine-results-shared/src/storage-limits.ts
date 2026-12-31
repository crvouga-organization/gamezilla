import { MAX_BLOB_BYTES } from './blob-wire';

export const MAX_ACTOR_BLOB_BYTES = 2 * MAX_BLOB_BYTES;

export const MAX_ACTOR_BLOBS = 32;

export const MAX_STAGED_BLOB_BYTES = 2 * MAX_BLOB_BYTES;

export const UNREFERENCED_BLOB_TTL_MS = 24 * 60 * 60 * 1000;

export const SETTLED_BLOB_RETENTION_MS = 24 * 60 * 60 * 1000;

export const STAGED_ORPHAN_TTL_MS = 24 * 60 * 60 * 1000;

export const PRUNE_BLOB_BATCH = 20;
