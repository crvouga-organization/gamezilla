// @io-wall-ok environment
export type FailureRecording = 'off' | 'retain-on-failure';

export function failureRecordingOf(
  shard: string | undefined
): FailureRecording {
  return shard ? 'off' : 'retain-on-failure';
}

export const failureRecording = failureRecordingOf(
  process.env['STORYBOOK_SHARD']
);
