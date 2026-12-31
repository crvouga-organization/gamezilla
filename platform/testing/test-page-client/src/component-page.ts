// @io-wall-ok environment

import { expect, mock } from 'bun:test';
import * as linguiCore from '@lingui/core';

process.env['VITE_TEST_HOOKS'] = process.env['VITE_TEST_HOOKS'] ?? '1';

void mock.module('@lingui/core', () => linguiCore);
linguiCore.i18n.loadAndActivate({ locale: 'en', messages: {} });

const { default: _default, ...matchers } = await import(
  '@testing-library/jest-dom/matchers'
);

expect.extend(matchers);

const { behaveLikeAPage } = await import('./page');

behaveLikeAPage();
