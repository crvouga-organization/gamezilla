import { expect, test } from 'bun:test';
import { accessContentOf } from '../src/access-content';
import {
  parseIdentityConfiguration,
  parseProductIdentity,
} from '../src/identity-schema';
import { PRODUCT } from '../src/product-identity';

test('the default description keeps playing and hosting the same games free for everyone', () => {
  const copy = accessContentOf(
    parseProductIdentity({ ...PRODUCT, access: undefined })
  );
  expect(copy.description).toBe(
    `Everyone can play and host the same games for free without ads. Your support helps keep ${PRODUCT.brand.name} that way.`
  );
});

test('one custom summary reaches the catalog unless a provider description is supplied', () => {
  const copy = { name: 'Club', summary: '{name} keeps {product} open.' };
  const identity = { ...PRODUCT, access: { copy } };
  const content = accessContentOf(identity);
  expect(content.description).toBe(`Club keeps ${PRODUCT.brand.name} open.`);
  expect(content.text('summary', 'unused')).toBe(content.description);
  const separate = accessContentOf({
    ...PRODUCT,
    access: { copy: { ...copy, description: '{name} billing' } },
  });
  expect(separate.description).toBe('Club billing');
  expect(separate.text('summary', 'unused')).toBe(content.description);
});

test('an alternate deployment supplies its own offer, label, features and messaging', () => {
  const access = {
    checkout: false,
    grants: { pet: 'account', badge: 'manual' },
    copy: {
      name: 'Club',
      badge: 'Contributor',
      badgeToggle: 'Display my {badge} label',
      action: 'Join {name}',
      trialAction: 'Explore {name} for {days} days',
      description: '{name} at {product}',
      petBenefit: 'Design a dinosaur',
    },
  };
  const identity = parseProductIdentity({ ...PRODUCT, access });
  const copy = accessContentOf(identity);
  expect(copy.description).toBe('Club at ' + PRODUCT.brand.name);
  expect(copy.text('badgeToggle', 'unused')).toBe(
    'Display my Contributor label'
  );
  expect(copy.text('action', 'unused')).toBe('Join Club');
  expect(copy.text('trialAction', 'unused', 14)).toBe(
    'Explore Club for 14 days'
  );
  expect(copy.text('petBenefit', 'unused')).toBe('Design a dinosaur');
  expect(copy.text('welcomeTitle', 'translated')).toBe('translated');
  expect(parseIdentityConfiguration(identity).access).toEqual(access);
});

test('configuration cannot introduce arbitrary permission grants or empty labels', () => {
  for (const access of [
    { grants: { adminAccess: 'account' } },
    { grants: { badge: 'all' } },
    { copy: { badge: '   ' } },
    { checkout: 'off' },
  ])
    expect(() => parseProductIdentity({ ...PRODUCT, access })).toThrow();
});
