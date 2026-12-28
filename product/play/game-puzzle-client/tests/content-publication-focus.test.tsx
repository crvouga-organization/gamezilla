import { afterEach, expect, test } from 'bun:test';
import type { ContentPublicationCopyState } from '@product/puzzle-publication-client/content-publication-copy-state';
import { cleanup, screen } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import {
  builder,
  DESKTOP,
  mount,
  PHONE,
  publication,
} from './content-publication-fixtures';

afterEach(cleanup);

async function enter(): Promise<void> {
  await userEvent.keyboard('{Enter}');
  flush();
}

for (const viewport of [PHONE, DESKTOP]) {
  test(`Enter follows Validate, Publish and the new edition at ${viewport.width}px`, async () => {
    const [valid, validate] = createSignal(false);
    const [published, publish] = createSignal(false);
    let viewed = false;
    mount(
      () =>
        builder({
          kind: 'pack',
          get publication() {
            return publication({
              kind: 'pack',
              published: true,
              get validation() {
                return valid() ? 'valid' : 'unchecked';
              },
              get copyState(): ContentPublicationCopyState {
                return published()
                  ? { kind: 'edition', current: true }
                  : { kind: 'draft' };
              },
              onValidate: async () => {
                validate(true);
              },
              onPublish: async () => {
                publish(true);
              },
              onViewPublication: () => {
                viewed = true;
              },
            });
          },
        }),
      viewport
    );
    screen.getByTestId('content-validate').focus();
    await enter();
    expect(screen.getByTestId('content-publish')).toHaveFocus();
    await enter();
    const view = screen.getByTestId('content-view-publication');
    expect(view).toHaveAttribute('data-variant', 'solid');
    expect(view).toHaveFocus();
    await enter();
    expect(viewed).toBe(true);
  });
}

for (const leave of ['blur', 'move']) {
  test(`validation respects a deliberate ${leave} while the check is running`, async () => {
    const check = Promise.withResolvers<void>();
    const [valid, validate] = createSignal(false);
    mount(() =>
      publication({
        proven: true,
        published: true,
        get validation() {
          return valid() ? 'valid' : 'unchecked';
        },
        onValidate: async () => {
          await check.promise;
          validate(true);
        },
      })
    );
    const validateButton = screen.getByTestId('content-validate');
    const withdraw = screen.getByTestId('content-withdraw');
    validateButton.focus();
    await enter();
    if (leave === 'blur') validateButton.blur();
    else withdraw.focus();
    check.resolve();
    await screen.findByTestId('content-validation-passed');
    expect(screen.getByTestId('content-publish')).not.toHaveFocus();
    if (leave === 'move') expect(withdraw).toHaveFocus();
  });
}

test('a pending publication never moves focus to the old edition or a later sync', async () => {
  const [copy, change] = createSignal<ContentPublicationCopyState>({
    kind: 'draft',
  });
  mount(() =>
    publication({
      proven: true,
      validation: 'valid',
      published: true,
      get copyState() {
        return copy();
      },
      get pending() {
        return copy().kind === 'pending' ? 'online' : null;
      },
      onPublish: async () => {
        change({ kind: 'pending', connection: 'online' });
      },
    })
  );
  screen.getByTestId('content-publish').focus();
  await enter();
  expect(screen.getByTestId('content-view-publication')).not.toHaveFocus();
  const withdraw = screen.getByTestId('content-withdraw');
  withdraw.focus();
  change({ kind: 'edition', current: true });
  flush();
  expect(withdraw).toHaveFocus();
});

test('a failed check cannot focus Publish when validation later syncs', async () => {
  const [valid, validate] = createSignal(false);
  mount(() =>
    publication({
      proven: true,
      published: true,
      get validation() {
        return valid() ? 'valid' : 'unchecked';
      },
      onValidate: async () => {
        throw new Error('The check failed.');
      },
    })
  );
  screen.getByTestId('content-validate').focus();
  await enter();
  const withdraw = screen.getByTestId('content-withdraw');
  withdraw.focus();
  validate(true);
  flush();
  expect(withdraw).toHaveFocus();
});
