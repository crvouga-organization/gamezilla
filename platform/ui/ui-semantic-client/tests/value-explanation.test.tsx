import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ValueExplanation } from '../src/semantic-status';

// regression: hidden-width-wording-read-as-visible-label
test('only the current wording is painted, without any stylesheet', () => {
  const view = renderWithI18n(() => (
    <ValueExplanation
      possibilities={['saved', 'total'] as const}
      current="saved"
      describe={(count) => (count === 'saved' ? '0 of 5' : '5 of 5')}
    />
  ));
  try {
    expect(view.getByText('0 of 5').style.visibility).toBe('visible');
    expect(view.getByText('5 of 5').style.visibility).toBe('hidden');
  } finally {
    view.unmount();
  }
});
