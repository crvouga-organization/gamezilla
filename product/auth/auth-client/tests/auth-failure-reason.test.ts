import { expect, test } from 'bun:test';
import { i18n } from '@lingui/core';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { authFlowReason } from '@product/auth-client/auth-flow-messages';

i18n.loadAndActivate({ locale: 'en', messages: {} });

test('a sign-in without a connection says it needs one, not that it was cancelled', () => {
  expect(authFlowReason(i18n, new HttpNetworkError('raw transport text'))).toBe(
    'This needs a connection. Check yours, or work online if you chose to work offline.'
  );
});

test('an unknown failure gives no reason, so its raw text is never shown', () => {
  expect(authFlowReason(i18n, new Error('raw server text'))).toBeNull();
});
