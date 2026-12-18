export const ApiSecretName = {
  dbUrl: 'DATABASE_URL',
  apiUrl: 'API_URL',
  authSecret: 'AUTH_SECRET',
  s3AccessKeyId: 'S3_ACCESS_KEY_ID',
  s3SecretAccessKey: 'S3_SECRET_ACCESS_KEY',
  s3Bucket: 'S3_BUCKET',
  s3Endpoint: 'S3_ENDPOINT',
  s3Region: 'S3_REGION',
} as const;

export const SHARED_DATA_SECRET_NAMES = [
  'SHARED_DATA_BUCKET',
  'SHARED_DATA_ENDPOINT',
  'SHARED_DATA_REGION',
  'SHARED_DATA_ACCESS_KEY_ID',
  'SHARED_DATA_SECRET_ACCESS_KEY',
] as const;
