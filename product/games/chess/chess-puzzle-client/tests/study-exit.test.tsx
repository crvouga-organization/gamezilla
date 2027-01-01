import { expect, mock, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { fireEvent, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { chessSavedKv } from '../src/chess-saved-preferences.example';
import { branch, note } from './study-fixture';
import { controls, session, studyView } from './study-view';

const lines = asKeyword('chess.study/lines-v1');

function delayWrites() {
  const kv = chessSavedKv({});
  const write = Promise.withResolvers<void>();
  let delayed = true;
  return {
    kv,
    write,
    resume: () => {
      delayed = false;
    },
    storage: {
      ...kv,
      put: async (...args: Parameters<typeof kv.put>) => {
        if (args[0] === lines && delayed) await write.promise;
        return kv.put(...args);
      },
    },
  };
}

async function editedPosition() {
  const storage = delayWrites();
  const seed = await session(storage.kv);
  seed.book.save(branch('e2e4', 'c7c5'));
  flush();
  seed.close();
  const back = mock(() => undefined);
  const view = studyView(
    storage.storage,
    undefined,
    { width: 320, height: 454 },
    { back }
  );
  await view.openTools('Analysis');
  view.getByRole('button', { name: '1. e4' }).click();
  flush();
  const comment = () => view.getByRole('textbox', { name: 'Comment on 1. e4' });
  fireEvent.input(comment(), { target: { value: 'Watch for c5' } });
  flush();
  view.closeTools();
  const leave = () => {
    view.getByRole('button', { name: 'Back to replay' }).click();
    flush();
  };
  return { ...storage, view, comment, back, leave };
}

test('header Back after a rejected study write keeps the cursor and the note until retry succeeds', async () => {
  const { kv, write, resume, view, comment, back, leave } =
    await editedPosition();
  try {
    write.reject(new Error('No space'));
    await view.findByText('Changes not saved. Open My lines to retry.');
    leave();
    expect(back).not.toHaveBeenCalled();
    expect(view.getByText('Black to move')).toBeVisible();
    await view.openTools('Analysis');
    expect(comment()).toHaveValue('Watch for c5');
    resume();
    view.getByRole('button', { name: 'Retry save' }).click();
    flush();
    await waitFor(() => expect(back).toHaveBeenCalledTimes(1));
  } finally {
    view.unmount();
  }
  const saved = await session(kv);
  try {
    expect(saved.book.entries()[0]?.notes?.[1]).toEqual(note('Watch for c5'));
  } finally {
    saved.close();
  }
});

test('header Back during an outstanding write waits and resumes once after success', async () => {
  const { write, view, back, leave } = await editedPosition();
  try {
    leave();
    expect(back).not.toHaveBeenCalled();
    write.resolve();
    await waitFor(() => expect(back).toHaveBeenCalledTimes(1));
  } finally {
    view.unmount();
  }
});

test('challenge Done keeps a rejected attempt until the player deliberately leaves without saving', async () => {
  const { storage, write } = delayWrites();
  const exit = mock(() => undefined);
  const { view, details, click, move } = controls(storage, { onExit: exit });
  try {
    await details('Train');
    click('Survival');
    move('d5c7');
    expect(view.getByText('Missed')).toBeVisible();
    click('Done');
    expect(exit).not.toHaveBeenCalled();
    write.reject(new Error('Device full'));
    await view.findByRole('button', { name: 'Retry save' });
    expect(exit).not.toHaveBeenCalled();
    click('Leave without saving');
    expect(exit).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
  }
});

test('closing recovery keeps a missed tactic and a successful retry finishes the challenge once', async () => {
  const { kv, storage, write, resume } = delayWrites();
  const exit = mock(() => undefined);
  const { view, details, click, move } = controls(storage, { onExit: exit });
  try {
    await details('Train');
    click('Survival');
    move('d5c7');
    click('Done');
    write.reject(new Error('Device full'));
    const dialog = await view.findByRole('dialog', {
      name: 'Study changes not saved',
    });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    flush();
    await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
    expect(view.getByText('Missed')).toBeVisible();
    expect(exit).not.toHaveBeenCalled();
    click('Done');
    const retry = await view.findByRole('button', { name: 'Retry save' });
    resume();
    retry.click();
    flush();
    await waitFor(() => expect(exit).toHaveBeenCalledTimes(1));
  } finally {
    view.unmount();
  }
  const saved = await session(kv);
  try {
    expect(saved.book.entries()[0]?.result).toBe('retry');
  } finally {
    saved.close();
  }
});

test('two Done taps during a slow challenge save only leave once', async () => {
  const { storage, write } = delayWrites();
  const exit = mock(() => undefined);
  const { view, details, click, move } = controls(storage, { onExit: exit });
  try {
    await details('Train');
    click('Survival');
    move('d5c7');
    click('Done');
    click('Done');
    expect(exit).not.toHaveBeenCalled();
    write.resolve();
    await waitFor(() => expect(exit).toHaveBeenCalledTimes(1));
  } finally {
    view.unmount();
  }
});
