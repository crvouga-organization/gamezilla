import { expect, test } from 'bun:test';
import { accessContentOf } from '../src/access-content';
import {
  parseIdentityConfiguration,
  parseProductIdentity,
} from '../src/identity-schema';
import { PRODUCT } from '../src/product-identity';

test('an alternate deployment supplies its own offer, label, features and messaging', () => {
  const access = {
    checkout: false,
    grants: { profileTheme: 'account', badge: 'manual' },
    copy: {
      name: 'Club',
      badge: 'Contributor',
      badgeToggle: 'Display my {badge} label',
      action: 'Join {name}',
      trialAction: 'Explore {name} for {days} days',
      description: '{name} at {product}',
      profileThemeBenefit: 'Design a profile',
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
  expect(copy.text('profileThemeBenefit', 'unused')).toBe('Design a profile');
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
