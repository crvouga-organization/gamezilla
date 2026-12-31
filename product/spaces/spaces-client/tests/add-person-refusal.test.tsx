import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SpaceShareAddPeopleFeedback } from '@product/spaces-client/space-share-add-people-view';
import { useAddSpaceUser } from '@product/spaces-client/use-add-space-user';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup } from '@solidjs/testing-library';

afterEach(cleanup);

function refusing(code: string): MutationClient {
  return {
    query: async () => [],
    mutate: async () => ({
      ok: false,
      failures: [
        {
          rule: code,
          code,
          message: 'Permission denied: spaces:invite-user',
        },
      ],
    }),
    drain: async () => undefined,
  };
}

async function refusedWith(code: string): Promise<Error> {
  const made: ReturnType<typeof useAddSpaceUser>[] = [];
  function Host() {
    made.push(useAddSpaceUser());
    return null;
  }
  renderWithI18n(() => (
    <MutationClientContext value={refusing(code)}>
      <Host />
    </MutationClientContext>
  ));
  const [answer] = await Promise.allSettled(
    made.map((add) => add('space-1', 'bob'))
  );
  if (answer?.status !== 'rejected' || !(answer.reason instanceof Error))
    throw new Error('The person was added.');
  return answer.reason;
}

async function toldTheHost(code: string) {
  const failure = await refusedWith(code);
  const view = renderWithI18n(() => (
    <SpaceShareAddPeopleFeedback
      access={{ allowed: true }}
      outcome={{ kind: 'failed', name: 'Bob', failure }}
      onRetry={() => undefined}
    />
  ));
  const said = view.getByText(/^Couldn't add Bob\./);
  expect(view.getByTestId(Handles.spaceAddFailed).contains(said)).toBe(true);
  return {
    words: said.textContent?.trim(),
    isExplained: said.closest('[data-unexplained]') === null,
  };
}

// regression: a-refused-invitation-showed-words-of-the-server
test.each([
  ['not_granted', 'They may limit who can invite them to spaces.'],
  ['restricted', 'They may limit who can invite them to spaces.'],
  ['SPACE_PERMISSION_DENIED', 'Only the host can add people to this space.'],
  ['SPACE_NOT_FOUND', "This space isn't open any more."],
])(
  'a person refused with %s is explained to the host',
  async (code, reason) => {
    expect(await toldTheHost(code)).toEqual({
      words: `Couldn't add Bob. ${reason}`,
      isExplained: true,
    });
  }
);

test('words of the server never reach the host', async () => {
  expect(await toldTheHost('UNKNOWN')).toEqual({
    words: "Couldn't add Bob.",
    isExplained: false,
  });
});
