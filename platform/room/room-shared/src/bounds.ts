import { assert } from '@platform/assert-shared/singleton';

export const MAX_PENDING_OUTBOUND_COMMANDS = 1_024;

export const MAX_COMMANDS_PER_FRAME = 128;

export const MAX_COMMAND_WAIT_MS = 30 * 24 * 60 * 60 * 1_000;

export const MAX_WELCOME_ENTRIES_PER_FRAME = 512;

export const MAX_ROSTER_SIZE = 64;

export const MAX_CLIENT_FRAME_BYTES = 1_048_576;

const MAX_UTF8_BYTES_PER_CODE_UNIT = 3;

export function exceedsClientFrameLimit(text: string): boolean {
  if (text.length * MAX_UTF8_BYTES_PER_CODE_UNIT <= MAX_CLIENT_FRAME_BYTES)
    return false;
  return new TextEncoder().encode(text).byteLength > MAX_CLIENT_FRAME_BYTES;
}

assert.ok(
  MAX_PENDING_OUTBOUND_COMMANDS > 0,
  'Tiger: MAX_PENDING_OUTBOUND_COMMANDS'
);
assert.ok(MAX_COMMANDS_PER_FRAME > 1, 'Tiger: MAX_COMMANDS_PER_FRAME');
assert.ok(
  MAX_COMMANDS_PER_FRAME <= MAX_PENDING_OUTBOUND_COMMANDS,
  'Tiger: commands per frame upper bound'
);
assert.ok(
  MAX_WELCOME_ENTRIES_PER_FRAME > 0,
  'Tiger: MAX_WELCOME_ENTRIES_PER_FRAME'
);
assert.ok(MAX_ROSTER_SIZE > 0, 'Tiger: MAX_ROSTER_SIZE');
assert.ok(
  MAX_PENDING_OUTBOUND_COMMANDS <= 1024,
  'Tiger: pending outbound upper bound'
);
assert.ok(
  MAX_WELCOME_ENTRIES_PER_FRAME <= 4096,
  'Tiger: welcome batch upper bound'
);
assert.ok(MAX_ROSTER_SIZE <= 256, 'Tiger: roster size upper bound');
assert.ok(MAX_CLIENT_FRAME_BYTES > 0, 'Tiger: MAX_CLIENT_FRAME_BYTES');
