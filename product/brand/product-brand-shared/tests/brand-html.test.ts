import { expect, test } from 'bun:test';
import { renderBrandHtml } from '@product/product-brand-shared/brand-html';
import { syntheticIdentity } from '@product/product-brand-shared/synthetic-identity';

test('the opening document draws the brand mark as decoration beside the name', () => {
  const identity = syntheticIdentity();
  const html = renderBrandHtml(
    '<div>%BRAND_MARK%</div><h1>%BRAND_NAME%</h1>',
    identity
  );
  expect(html).toContain('<svg aria-hidden="true" focusable="false"');
  expect(html).toContain(identity.brand.name);
  expect(html).not.toContain('%BRAND_MARK%');
});
