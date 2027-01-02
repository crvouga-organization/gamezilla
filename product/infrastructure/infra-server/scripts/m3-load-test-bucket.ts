import {
  DeleteObjectsCommand,
  ListObjectsV2Command,
  type ListObjectsV2CommandOutput,
  S3Client,
} from '@aws-sdk/client-s3';

const TEST_SUFFIX = 'm3-load-test';
const MAX_DELETE_PAGES = 100;

export async function emptyTestBucket(input: {
  readonly bucket: string;
  readonly endpoint: string;
  readonly region: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}): Promise<number> {
  if (!input.bucket.includes(TEST_SUFFIX))
    throw new Error(`refusing to empty non-test bucket "${input.bucket}"`);
  const client = new S3Client({
    region: input.region,
    endpoint: input.endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: input.accessKeyId,
      secretAccessKey: input.secretAccessKey,
    },
  });
  let deleted = 0;
  let token: string | undefined;
  try {
    for (let page = 0; page < MAX_DELETE_PAGES; page += 1) {
      let listed: ListObjectsV2CommandOutput;
      try {
        listed = await client.send(
          new ListObjectsV2Command({
            Bucket: input.bucket,
            ContinuationToken: token,
          })
        );
      } catch (error) {
        if (error instanceof Error && error.name === 'NoSuchBucket')
          return deleted;
        throw error;
      }
      const keys = (listed.Contents ?? []).flatMap((obj) =>
        obj.Key === undefined ? [] : [{ Key: obj.Key }]
      );
      if (keys.length > 0) {
        await client.send(
          new DeleteObjectsCommand({
            Bucket: input.bucket,
            Delete: { Objects: keys, Quiet: true },
          })
        );
        deleted += keys.length;
      }
      if (!listed.IsTruncated || listed.NextContinuationToken === undefined)
        return deleted;
      token = listed.NextContinuationToken;
    }
    throw new Error(
      `exceeded ${String(MAX_DELETE_PAGES)} pages emptying bucket`
    );
  } finally {
    client.destroy();
  }
}
