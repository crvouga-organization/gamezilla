import type { S3ObjectStoreConfig } from '@platform/object-store-s3-shared/s3-config';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { lazyObjectStore } from '@platform/object-store-shared/lazy-object-store';

export { lazyObjectStore };

export function lazyS3ObjectStore(config: S3ObjectStoreConfig): ObjectStore {
  return lazyObjectStore(async () => {
    const { createS3ObjectStore } = await import(
      '@platform/object-store-s3-server/impl-s3'
    );
    return createS3ObjectStore(config);
  });
}
