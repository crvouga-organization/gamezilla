import { expect, test } from 'bun:test';
import { settings } from '../src/settings';
import { config, fakeApi } from './github-fake';

const variables = [
  { name: 'FACTORY_ENABLED', value: 'true' },
  { name: 'INFERENCE_MODEL', value: 'small' },
  { name: 'UNRELATED', value: 'hidden' },
];

test('the listed settings mark the on/off variable and hide the rest', async () => {
  const { api } = fakeApi({ rest: () => ({ variables }) });
  expect(await settings(api, 'owner/repo', config).list()).toEqual([
    { name: 'FACTORY_ENABLED', value: 'true', role: 'enabled' },
    { name: 'INFERENCE_MODEL', value: 'small' },
  ]);
});

test('the on/off variable is listed even when it is not a shown variable', async () => {
  const { api } = fakeApi({ rest: () => ({ variables }) });
  const narrow = { ...config, shownVariables: ['INFERENCE_'] };
  expect(await settings(api, 'owner/repo', narrow).list()).toEqual([
    { name: 'FACTORY_ENABLED', value: 'true', role: 'enabled' },
    { name: 'INFERENCE_MODEL', value: 'small' },
  ]);
});

test('turning the factory off writes the on/off variable', async () => {
  const { api, calls } = fakeApi({});
  await settings(api, 'owner/repo', config).enable(false);
  expect(calls).toEqual([
    'PATCH repos/owner/repo/actions/variables/FACTORY_ENABLED',
  ]);
});
