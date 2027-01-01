import { expect, test } from 'bun:test';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { createLocalSoloSpaces } from '@product/spaces-client/local-solo-spaces';
import {
  createSpaceLink,
  useResumeInterruptedShare,
} from '@product/spaces-client/use-space-link';
import { createSignal, flush } from 'solid-js';
import {
  type FakeMutationOptions,
  fakeMutationClient,
  withRoot,
} from './solo-space-doubles';

const SPACE = 'space-a';
const URL = 'https://example.test/space/space-a';
const DETAILS = { title: 'Friday', text: 'Join Friday' };
const REFUSED: FakeMutationOptions = {
  failWith: { message: 'You host as many spaces as you may.' },
};

const WAYS = [
  ['copy', false, URL],
  ['copy', true, URL],
  ['share', false, URL],
  ['share', true, '/space/space-a'],
] as const;

function invitation(
  how: 'copy' | 'share',
  native: boolean,
  options?: FakeMutationOptions
) {
  const spaces = createLocalSoloSpaces(new KvImplInMemory(), () => 'alice');
  const { client, calls } = fakeMutationClient(options);
  const handedOut: string[] = [];
  const details: unknown[] = [];
  const reasons: string[] = [];
  const nativeShare = async (path: string, message?: unknown) => {
    handedOut.push(path);
    details.push(message);
  };
  const link = createSpaceLink(
    {
      origin: () => 'https://example.test',
      clipboard: {
        writeText: async (text) => {
          handedOut.push(text);
        },
      },
      ...(native ? { shareLink: nativeShare } : {}),
    },
    (spaceId, reason) => {
      reasons.push(reason);
      return spaces.promote(spaceId, {
        mutationClient: client,
        admissions: null,
      });
    },
    spaces
  );
  return {
    spaces,
    calls,
    reasons,
    handedOut,
    details,
    prepare: () => link.prepare(SPACE, `${how}-link`),
    press: () =>
      how === 'copy'
        ? link.copy(SPACE, 'copy-link')
        : link.share(SPACE, 'share-link', DETAILS),
  };
}

// regression: a-refused-share-still-said-link-copied
test.each(WAYS)(
  'refusing %s hands out nothing (built-in sheet: %p)',
  (how, native) =>
    withRoot(async () => {
      const invite = invitation(how, native, REFUSED);
      await invite.spaces.register(SPACE, 'alice');
      const done = invite.press();
      expect(invite.handedOut).toEqual([]);
      await expect(done).rejects.toThrow('You host as many spaces as you may.');
      expect(invite.spaces.isLocal(SPACE)).toBe(true);
      expect(invite.handedOut).toEqual([]);
      expect(invite.prepare()).toBeDefined();
    })
);

test.each(WAYS)(
  '%s prepares once and hands out exactly one link on the final press (built-in sheet: %p)',
  (how, native, url) =>
    withRoot(async () => {
      const invite = invitation(how, native);
      await invite.spaces.register(SPACE, 'alice');
      const prepare = invite.prepare();
      expect(invite.reasons).toEqual([]);
      expect(prepare).toBeDefined();
      await prepare?.();
      expect(invite.handedOut).toEqual([]);
      expect(invite.spaces.isLocal(SPACE)).toBe(false);
      expect(invite.prepare()).toBeUndefined();
      const done = invite.press();
      expect(invite.handedOut).toEqual([url]);
      await done;
      expect(invite.handedOut).toEqual([url]);
      expect(invite.reasons).toEqual([`${how}-link`]);
      expect(invite.calls).toEqual([
        { name: 'startSpace', args: { spaceId: SPACE } },
      ]);
      expect(invite.details).toEqual(
        native && how === 'share' ? [DETAILS] : []
      );
    })
);

test.each(WAYS)(
  '%s for an already shared space runs in the original press (built-in sheet: %p)',
  (how, native, url) =>
    withRoot(async () => {
      const invite = invitation(how, native, REFUSED);
      await invite.spaces.whenReady();
      expect(invite.prepare()).toBeUndefined();
      const done = invite.press();
      expect(invite.handedOut).toEqual([url]);
      await done;
      expect(invite.handedOut).toEqual([url]);
      expect(invite.reasons).toEqual([]);
    })
);

test('a stopped local space cannot produce a link even when promotion resolves', () =>
  withRoot(async () => {
    const invite = invitation('share', true);
    await invite.spaces.register(SPACE, 'alice');
    await invite.spaces.markStopped(SPACE);
    await expect(invite.press()).rejects.toThrow('still local');
    expect(invite.calls).toEqual([]);
    expect(invite.handedOut).toEqual([]);
  }));

test('a space is not known to be shared while the device list is loading', () =>
  withRoot(async () => {
    const invite = invitation('copy', false);
    const prepare = invite.prepare();
    expect(prepare).toBeDefined();
    await prepare?.();
    expect(invite.prepare()).toBeUndefined();
    expect(invite.reasons).toEqual([]);
    expect(invite.handedOut).toEqual([]);
  }));

test('only a share interrupted before opening the space is resumed automatically', () =>
  withRoot(async () => {
    const [ready, loaded] = createSignal(false);
    const [sharing, markSharing] = createSignal(false);
    const [id, open] = createSignal(SPACE);
    const resumed: string[] = [];
    const spaces = { ready, isSharing: sharing, whileKept: async () => false };
    useResumeInterruptedShare(id, spaces, async (id) => {
      resumed.push(id);
    });
    await Promise.resolve();
    flush();
    loaded(true);
    flush();
    markSharing(true);
    flush();
    markSharing(false);
    flush();
    expect(resumed).toEqual([]);
    open('space-b');
    markSharing(true);
    flush();
    await Promise.resolve();
    expect(resumed).toEqual(['space-b']);
  }));

test('opening a space during a lobby share does not queue a second attempt behind a refusal', () =>
  withRoot(async () => {
    const spaces = createLocalSoloSpaces(new KvImplInMemory(), () => 'alice');
    const [current, open] = createSignal('');
    const resumed: string[] = [];
    useResumeInterruptedShare(current, spaces, async (id) => {
      resumed.push(id);
    });
    await spaces.register(SPACE, 'alice');
    const { client } = fakeMutationClient(REFUSED);
    const started = Promise.withResolvers<void>();
    const answer = Promise.withResolvers<void>();
    const preparing = spaces.promote(SPACE, {
      admissions: null,
      mutationClient: {
        ...client,
        mutate: async (mutation, args) => {
          started.resolve();
          await answer.promise;
          return client.mutate(mutation, args);
        },
      },
    });
    await started.promise;
    open(SPACE);
    flush();
    answer.resolve();
    await expect(preparing).rejects.toThrow(
      'You host as many spaces as you may.'
    );
    await spaces.whileKept(SPACE, async () => undefined);
    expect(resumed).toEqual([]);
  }));
