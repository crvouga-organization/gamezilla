import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import { lazyObjectStore } from '@pkgs/object-store-root-shared-ts/lazy-object-store';
import type { S3ObjectStoreConfig } from '@pkgs/object-store-s3-shared-ts/s3-config';

export { lazyObjectStore };

export function lazyS3ObjectStore(config: S3ObjectStoreConfig): ObjectStore {
  return lazyObjectStore(async () => {
    const { createS3ObjectStore } = await import(
      '@pkgs/object-store-s3-server-ts/impl-s3'
    );
    return createS3ObjectStore(config);
  });
}
