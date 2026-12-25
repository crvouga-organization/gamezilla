import type { HttpClient } from '@platform/http-client-shared/types';
import { S3SecretName } from '@platform/object-store-s3-shared/s3-config';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { appObjectStoreRootPrefix } from '@product/infra-storage-shared/scope';
import { lazyS3ObjectStore } from './lazy-object-store';

export type TelemetryArchiveEnv = Readonly<Record<string, string | undefined>>;

const NAMES = [
  S3SecretName.accessKeyId,
  S3SecretName.secretAccessKey,
  S3SecretName.bucket,
  S3SecretName.endpoint,
  S3SecretName.region,
] as const;

export function missingTelemetryArchiveSettings(
  env: TelemetryArchiveEnv
): readonly string[] {
  return NAMES.filter((name) => (env[name]?.trim() ?? '') === '');
}

export function telemetryArchiveStore(
  env: TelemetryArchiveEnv,
  http: HttpClient
): ObjectStore | null {
  if (missingTelemetryArchiveSettings(env).length > 0) return null;
  const read = (name: (typeof NAMES)[number]) => env[name]?.trim() ?? '';
  return lazyS3ObjectStore({
    accessKeyId: read(S3SecretName.accessKeyId),
    secretAccessKey: read(S3SecretName.secretAccessKey),
    bucket: read(S3SecretName.bucket),
    endpoint: read(S3SecretName.endpoint),
    region: read(S3SecretName.region),
    rootPrefix: appObjectStoreRootPrefix(),
    http,
  });
}
