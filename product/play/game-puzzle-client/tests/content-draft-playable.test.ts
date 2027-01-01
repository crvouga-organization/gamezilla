import { expect, test } from 'bun:test';
import {
  contentDraftAccess,
  contentDraftPlayable,
  contentDraftPreviewable,
  type DraftPlayableClient,
} from '@product/puzzle-builder-client/content-draft-playable';

test('a damaged draft cannot reach a preview or a playtest, while an unfinished one remains editable', () => {
  const seen: string[] = [];
  const client: DraftPlayableClient = {
    authoring: {
      editable: (value) => value !== 'damaged',
      readable: (value) => {
        seen.push(value);
        return value === 'ready';
      },
    },
    Preview: () => null,
  };
  expect(contentDraftAccess(client, 'damaged')).toEqual({
    editable: false,
    playable: false,
    previewable: false,
  });
  expect(contentDraftPlayable(client, 'damaged')).toBe(false);
  expect(contentDraftPreviewable(client, 'damaged')).toBe(false);
  expect(seen).toEqual([]);
  expect(contentDraftAccess(client, 'unfinished')).toEqual({
    editable: true,
    playable: false,
    previewable: true,
  });
  expect(contentDraftAccess(client, 'ready')).toEqual({
    editable: true,
    playable: true,
    previewable: true,
  });
  expect(seen).toEqual(['unfinished', 'ready']);
});

const game: DraftPlayableClient = {
  authoring: { readable: (definition: string) => definition === 'board' },
};

test('a puzzle draft is playable only when the game can read its board', () => {
  expect(contentDraftPlayable(game, 'board')).toBe(true);
  expect(contentDraftPlayable(game, 'not a board')).toBe(false);
});

test('a game without readable() leaves every draft playable', () => {
  const plain: DraftPlayableClient = { authoring: {} };
  expect(contentDraftPlayable(plain, 'anything')).toBe(true);
});

// regression: builder-preview-locked-for-game-preview
test('a game with its own Preview previews a draft it cannot yet play', () => {
  const drawn: DraftPlayableClient = {
    ...game,
    Preview: () => null,
  };
  expect(contentDraftPreviewable(drawn, 'not a board')).toBe(true);
});

test('a game previewing through its player waits until the draft is playable', () => {
  expect(contentDraftPreviewable(game, 'not a board')).toBe(false);
  expect(contentDraftPreviewable(game, 'board')).toBe(true);
});
