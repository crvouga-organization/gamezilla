import { expect } from 'bun:test';
import {
  copyContentEditorToTablet,
  renameContentDraft,
} from '@product/game-puzzle-harness/content-actions';
import { contentDraftTitle } from '@product/game-puzzle-harness/content-observations';
import { contentIssue } from '@product/game-puzzle-harness/content-publication-observations';
import {
  arrangeNamedPack,
  arrangeOtherGamePuzzle,
  editNamedPack,
  saveNamedPackOrder,
} from '@product/game-puzzle-harness/named-pack-actions';
import {
  arrangePackPuzzle,
  createPackDraft,
  createPuzzleInPack,
} from '@product/game-puzzle-harness/puzzle-pack-actions';
import {
  keptPackOrderChoices,
  packDraftDetails,
  workingPackOrder,
} from '@product/game-puzzle-harness/puzzle-pack-observations';
import { Given, Then, When } from './world';

Given(
  'Alice owns the pack draft {string} containing {string}',
  async (w, title: string, titles: string) => {
    await w.s.apply(arrangeNamedPack, { title, titles });
  }
);

Given(
  '{string} is a published puzzle of that game',
  async (w, title: string) => {
    await w.s.apply(arrangePackPuzzle, title);
  }
);

Given(
  '{string} is a published puzzle of another game',
  async (w, title: string) => {
    await w.s.apply(arrangeOtherGamePuzzle, title);
  }
);

Given(
  "Alice's phone and tablet had the pack draft {string} containing {string}",
  async (w, title: string, titles: string) => {
    await w.s.apply(arrangeNamedPack, { title, titles });
    await w.s.apply(copyContentEditorToTablet);
  }
);

Given(
  'Alice has saved the pack order {string} on her phone',
  async (w, titles: string) => {
    await w.s.apply(saveNamedPackOrder, 'alice:phone', titles);
  }
);

When(
  'Alice creates the pack draft {string} describing {string}',
  async (w, title: string, description: string) => {
    await w.s.apply(createPackDraft, { title, titles: [], description });
  }
);

When('Alice adds {string} to the pack draft', async (w, title: string) => {
  await w.s.apply(editNamedPack, { kind: 'add', title });
});

When(
  'Alice moves {string} before {string} in the pack draft',
  async (w, title: string, before: string) => {
    await w.s.apply(editNamedPack, { kind: 'move', title, before });
  }
);

When('Alice removes {string} from the pack draft', async (w, title: string) => {
  await w.s.apply(editNamedPack, { kind: 'remove', title });
});

When(
  'Alice creates the puzzle draft {string} from that pack',
  async (w, title: string) => {
    await w.s.apply(createPuzzleInPack, title);
  }
);

When(
  "Alice saves the pack order {string} from her tablet's earlier draft",
  async (w, titles: string) => {
    await w.s.apply(saveNamedPackOrder, 'alice:tablet', titles);
  }
);

Then(
  'Alice has a private pack draft {string} describing {string}',
  async (w, title: string, description: string) => {
    expect(await w.s.read(packDraftDetails)).toEqual({ title, description });
  }
);

Then(
  'the pack draft contains {string} in that order',
  async (w, titles: string) => {
    expect(await w.s.read(workingPackOrder, 'alice:phone')).toBe(titles);
  }
);

Then('the pack draft contains only {string}', async (w, title: string) => {
  expect(await w.s.read(workingPackOrder, 'alice:phone')).toBe(title);
});

Then('Alice is told pack puzzles must belong to the same game', async (w) => {
  expect(await w.s.read(contentIssue, 'alice:phone')).toBe(
    'PACK_GAME_MISMATCH'
  );
});

Then('Alice is told that puzzle is already in the pack', async (w) => {
  expect(await w.s.read(contentIssue, 'alice:phone')).toBe(
    'PACK_DUPLICATE_PUZZLE'
  );
});

Then('Alice can edit the puzzle draft {string}', async (w, title: string) => {
  expect(await w.s.read(contentDraftTitle, 'alice:phone')).toBe(title);
  const edited = `${title} at dawn`;
  await w.s.apply(renameContentDraft, 'alice:phone', edited);
  expect(await w.s.read(contentDraftTitle, 'alice:phone')).toBe(edited);
  await w.s.apply(renameContentDraft, 'alice:phone', title);
  expect(await w.s.read(contentDraftTitle, 'alice:phone')).toBe(title);
});

Then('Alice can choose either saved pack order', async (w) => {
  expect(
    await w.s.until(keptPackOrderChoices, {
      pred: (orders) =>
        orders.includes('Harbor, River, Valley') &&
        orders.includes('Valley, River, Harbor'),
      maxMs: 5000,
    })
  ).toEqual(
    expect.arrayContaining(['Harbor, River, Valley', 'Valley, River, Harbor'])
  );
});
