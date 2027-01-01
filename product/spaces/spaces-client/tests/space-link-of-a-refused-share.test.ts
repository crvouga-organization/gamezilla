import { expect, test } from 'bun:test';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { createLocalSoloSpaces } from '@product/spaces-client/local-solo-spaces';
import { createSpaceLink } from '@product/spaces-client/use-space-link';
import {
  type FakeMutationOptions,
  fakeMutationClient,
  withRoot,
} from './solo-space-doubles';

const REFUSED: FakeMutationOptions = {
  failWith: { message: 'You host as many spaces as you may.' },
};

async function handOut(
  how: 'copy' | 'share',
  isNative: boolean,
  options?: FakeMutationOptions
) {
  const handedOut: string[] = [];
  const outcome = { failed: false, inThePress: 0, isStillLocal: false };
  await withRoot(async () => {
    const spaces = createLocalSoloSpaces(new KvImplInMemory(), () => 'alice');
    await spaces.register('space-a', 'alice');
    const { client } = fakeMutationClient(options);
    const hand = async (link: string): Promise<void> => {
      handedOut.push(link);
    };
    const link = createSpaceLink(
      {
        origin: () => 'https://example.test',
        clipboard: { writeText: hand },
        ...(isNative ? { shareLink: hand } : {}),
      },
      (spaceId) =>
        spaces.promote(spaceId, { mutationClient: client, admissions: null })
    );
    const done =
      how === 'copy'
        ? link.copy('space-a', 'copy-link')
        : link.share('space-a', 'share-link', { text: 'Join my space' });
    outcome.inThePress = handedOut.length;
    outcome.failed = await done.then(
      () => false,
      () => true
    );
    outcome.isStillLocal = spaces.isLocal('space-a');
  });
  return { ...outcome, handedOut };
}

const WAYS = [
  ['copy', false, 'https://example.test/space/space-a'],
  ['share', false, 'https://example.test/space/space-a'],
  ['share', true, '/space/space-a'],
] as const;

// regression: a-refused-share-still-said-link-copied
test.each(WAYS)(
  'a %s fails when the space could not be shared (built-in sheet: %p)',
  async (how, isNative) => {
    const outcome = await handOut(how, isNative, REFUSED);
    expect(outcome.failed).toBe(true);
    expect(outcome.isStillLocal).toBe(true);
    expect(outcome.handedOut).toEqual([]);
  }
);

test.each(WAYS)(
  'a %s hands out the link within the press (built-in sheet: %p)',
  async (how, isNative, link) => {
    expect(await handOut(how, isNative)).toEqual({
      failed: false,
      inThePress: 1,
      isStillLocal: false,
      handedOut: [link],
    });
  }
);
