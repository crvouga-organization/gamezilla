import { expect, test } from 'bun:test';
import { AppBarView } from '@product/app-client/app-bar-view';
import { brandMarkSource } from '@product/brand-shared/brand-mark';
import { PRODUCT_NAME } from '@product/identity-shared/product-identity';
import { screen } from '@solidjs/testing-library';
import { renderChrome } from './render-chrome';

// regression: extracted-header-loses-configured-brand
test('the extracted header shows the exact product spelling and the configured mark', () => {
  renderChrome(() => (
    <AppBarView tabs={[]} pathname="/" onSelect={() => undefined} />
  ));
  const logo = screen.getByRole('img', { name: PRODUCT_NAME });
  expect(logo.textContent).toBe(PRODUCT_NAME);
  expect(logo.querySelector('img')).toHaveAttribute('src', brandMarkSource());
  expect(logo.querySelector('img')).toHaveAttribute('alt', '');
});
