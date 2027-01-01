import { expect, mock, test } from 'bun:test';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { Kv } from '@platform/kv-shared/interface';
import { kvKeyword } from '@platform/kv-shared/kv-state-codec';
import { FormationTools } from '@product/battleship-client/battleship-formations';
import meta, {
  FleetSaveFailed,
} from '@product/battleship-client/battleship-setup-board.stories';
import {
  fleetDevice,
  BLUE_FLEET as PRIOR,
} from '@product/battleship-client/battleship-setup-placement.example';
import { fireEvent, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderBoard } from './render';

const KEY = kvKeyword('ui.prefs/battleship-formation');
const VALUE = kvKeyword('ui.prefs/value');
const DRAFT =
  'fleet:carrier@a1h;battleship@a3v;cruiser@c3v;submarine@e3v;destroyer@g3v';

function mount(kv: Kv, initial = DRAFT, locked = false) {
  const [setup, setSetup] = createSignal(initial);
  const view = renderBoard(() => (
    <KvProvider value={kv}>
      <FormationTools
        setup={setup()}
        position="bs:3:notouch:"
        locked={locked}
        onChange={setSetup}
      />
    </KvProvider>
  ));
  const button = (name: string) => view.getByRole('button', { name });
  const press = (name: string) => {
    fireEvent.click(button(name));
    flush();
  };
  expect(view.queryByRole('button', { name: 'Save fleet' })).toBeNull();
  press('More tools');
  return { setup, view, button, press };
}

test('a rejected fleet save keeps the previous favorite and the current draft', async () => {
  const beforeSave = mock(() => Promise.resolve());
  const kv = fleetDevice(beforeSave);
  await kv.put(KEY, { [VALUE]: PRIOR });
  const board = mount(kv);
  await waitFor(() => expect(board.button('Load fleet')).toBeEnabled());
  beforeSave.mockRejectedValueOnce(new Error('Storage full'));
  board.press('Save fleet');
  await waitFor(() => {
    flush();
    expect(board.view.queryByRole('button', { name: 'Saved' })).toBeNull();
    expect(board.view.getByRole('alert')).toHaveTextContent('on this device');
  });
  expect(board.setup()).toBe(DRAFT);
  expect(board.button('Retry save')).toHaveFocus();
  expect(board.button('Retry save')).toHaveAccessibleDescription(
    /You can still use it in this game/
  );
  expect(board.view.container.textContent).not.toContain('Storage full');
  expect(board.button('Load fleet')).toBeEnabled();
  expect(await kv.get(KEY)).toEqual({ [VALUE]: PRIOR });
  board.press('Load fleet');
  expect(board.setup()).toBe(PRIOR);
  expect(board.view.queryByRole('alert')).toBeNull();
  expect(board.button('Saved')).toBeDisabled();
  board.press('Undo');
  expect(board.setup()).toBe(DRAFT);
  expect(board.button('Save fleet')).toBeEnabled();
  expect(board.view.queryByRole('alert')).toBeNull();
  board.view.unmount();

  const reopened = mount(kv);
  await waitFor(() => expect(reopened.button('Load fleet')).toBeEnabled());
  reopened.press('Load fleet');
  expect(reopened.setup()).toBe(PRIOR);
});

function pendingSave() {
  const write = Promise.withResolvers<void>();
  const beforeSave = mock(() => Promise.resolve()).mockImplementationOnce(
    () => write.promise
  );
  const kv = fleetDevice(beforeSave);
  const board = mount(kv);
  board.press('Save fleet');
  return { write, beforeSave, kv, board };
}

test('only a confirmed retry saves the fleet on this device across mounts', async () => {
  const { write, beforeSave, kv, board } = pendingSave();
  const saving = board.button('Saving fleet…');
  expect(saving).toBeDisabled();
  expect(saving).toHaveAttribute('aria-busy', 'true');
  expect(board.button('Load fleet')).toBeDisabled();
  expect(board.view.queryByRole('button', { name: 'Saved' })).toBeNull();
  fireEvent.click(saving);
  await waitFor(() => expect(beforeSave).toHaveBeenCalledTimes(1));
  write.reject(new Error('private device details'));
  const retry = await board.view.findByRole('button', { name: 'Retry save' });
  expect(retry).toBeEnabled();
  expect(retry).toHaveFocus();
  expect(board.view.container.textContent).not.toContain(
    'private device details'
  );
  expect(board.button('Load fleet')).toBeDisabled();
  expect(await kv.get(KEY)).toBeNull();
  board.press('Retry save');
  expect(board.view.queryByRole('alert')).toBeNull();
  await waitFor(() => expect(board.button('Saved')).toBeDisabled());
  expect(beforeSave).toHaveBeenCalledTimes(2);
  expect(board.setup()).toBe(DRAFT);
  expect(await kv.get(KEY)).toEqual({ [VALUE]: DRAFT });
  board.view.unmount();

  const reopened = mount(kv, '');
  await waitFor(() => expect(reopened.button('Load fleet')).toBeEnabled());
  reopened.press('Load fleet');
  expect(reopened.setup()).toBe(DRAFT);
  expect(reopened.button('Saved')).toBeDisabled();
});

test.each(['success', 'failure'])(
  'a late %s cannot claim or replace a different draft',
  async (result) => {
    const { write, board, beforeSave } = pendingSave();
    await waitFor(() => expect(beforeSave).toHaveBeenCalledTimes(1));
    board.press('Mirror sideways');
    const changed = board.setup();
    expect(changed).not.toBe(DRAFT);
    board.button('Undo').focus();
    if (result === 'success') write.resolve();
    else write.reject(new Error('Storage full'));
    await waitFor(() => expect(board.button('Save fleet')).toBeEnabled());
    expect(board.setup()).toBe(changed);
    expect(board.view.queryByRole('alert')).toBeNull();
    expect(board.button('Undo')).toHaveFocus();
    if (result === 'success') {
      board.press('Load fleet');
      expect(board.setup()).toBe(DRAFT);
    } else {
      expect(board.button('Load fleet')).toBeDisabled();
    }
  }
);

test('only a valid, unlocked fleet can be saved and invalid favorites stay unavailable', async () => {
  const kv = new KvImplInMemory();
  const incomplete = 'fleet:carrier@a1h';
  await kv.put(KEY, { [VALUE]: incomplete });
  for (const [setup, locked] of [
    ['', false],
    [incomplete, false],
    [DRAFT.replace('a3v', 'a2v'), false],
    [DRAFT, true],
  ] as const) {
    const board = mount(kv, setup, locked);
    expect(board.button('Save fleet')).toBeDisabled();
    board.press('Save fleet');
    expect(await kv.get(KEY)).toEqual({ [VALUE]: incomplete });
    expect(board.button('Load fleet')).toBeDisabled();
    expect(board.setup()).toBe(setup);
    board.view.unmount();
  }
});

test('retrying a failed save preserves the setup and clears the notice only after success', async () => {
  const onChange = mock(() => {});
  const view = renderBoard(
    () =>
      FleetSaveFailed.render({
        ...meta.args,
        ...FleetSaveFailed.args,
        onChange,
      }),
    320
  );
  fireEvent.click(await view.findByRole('button', { name: 'More tools' }));
  fireEvent.click(await view.findByRole('button', { name: 'Save fleet' }));
  const retry = await view.findByRole('button', { name: 'Retry save' });
  expect(retry).toHaveFocus();
  expect(retry).toHaveAccessibleDescription(/on this device/);
  expect(view.getAllByRole('alert')).toHaveLength(1);
  fireEvent.click(retry);
  expect(await view.findByRole('button', { name: 'Saved' })).toBeDisabled();
  expect(view.queryByRole('alert')).toBeNull();
  expect(view.getByTestId('game-session-setup-choose')).toBeEnabled();
  expect(onChange).not.toHaveBeenCalled();
});

test('a failed device save still lets the player lock in this fleet for the match', async () => {
  const onChange = mock(() => {});
  const view = renderBoard(() =>
    FleetSaveFailed.render({ ...meta.args, ...FleetSaveFailed.args, onChange })
  );
  fireEvent.click(await view.findByRole('button', { name: 'More tools' }));
  fireEvent.click(await view.findByRole('button', { name: 'Save fleet' }));
  expect(await view.findByRole('button', { name: 'Retry save' })).toHaveFocus();
  expect(view.getByRole('alert')).toBeVisible();
  const confirm = view.getByTestId('game-session-setup-choose');
  expect(confirm).toBeEnabled();
  fireEvent.click(confirm);
  expect(await view.findByTestId('game-session-setup-locked')).toBeVisible();
  expect(onChange).not.toHaveBeenCalled();
});
