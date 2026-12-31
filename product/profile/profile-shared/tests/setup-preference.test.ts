import { expect, test } from 'bun:test';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import {
  savedSetupPresets,
  withSetupPreset,
} from '@product/profile-shared/setup-preference';
import { updateProfileDetailsMutation } from '@product/profile-shared/update-profile-details-mutation';

test('an invalid preset cannot clear profile details or name another owner', async () => {
  for (const change of [
    { setupPreset: { game: 'tiles', preset: '5+3' }, ownerId: 'someone' },
    { setupPreset: { game: 'tiles', preset: 'x'.repeat(33) } },
    { setupPreset: { game: 'tiles', preset: '5+3', minutes: 42 } },
    { setupPreset: null },
    { setupPreset: { game: 'tiles', preset: '5+3' }, city: 'Paris' },
  ]) {
    expect(
      (await parseStandardSchema(updateProfileDetailsMutation.args, change)).ok
    ).toBe(false);
  }
});

test('missing and corrupt preferences are ignored, and only the last 32 games are kept', () => {
  for (const raw of [null, undefined, '[', '{"chess":1}'])
    expect(savedSetupPresets(raw)).toEqual({});
  let value = '';
  for (let n = 0; n < 33; n++)
    value = withSetupPreset(value, { game: `game-${n}`, preset: 'classic' });
  const saved = savedSetupPresets(value);
  expect(Object.keys(saved)).toHaveLength(32);
  expect(saved['game-0']).toBeUndefined();
  expect(saved['game-32']).toBe('classic');
});
