import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { SessionTerms } from '../src/game-facts';

function terms(variant?: string) {
  const view = renderWithI18n(() => (
    <SessionTerms status={{ minutes: 5, increment: 0, variant }} />
  ));
  const named = view.queryByTestId('game-session-variant')?.textContent;
  const unrated = view.queryByTestId('game-session-unrated')?.textContent;
  view.unmount();
  return { named, unrated };
}

test('a table names its rule variant beside its terms, and says nothing of the usual rules', () => {
  expect(terms('Chess960')).toEqual({ named: 'Chess960', unrated: 'Unrated' });
  expect(terms()).toEqual({ named: undefined, unrated: 'Unrated' });
});
