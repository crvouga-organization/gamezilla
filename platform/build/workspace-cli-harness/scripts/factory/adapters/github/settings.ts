import { arrayOf, checked, isString, objectOf } from '../../../checked-shape';
import { jsonField } from '../../../json-fields';
import type { Settings } from '../../ports/operations';
import type { GitHubApi } from './api';

const isVariables = arrayOf(objectOf({ name: isString, value: isString }));

export function settings(api: GitHubApi, repository: string): Settings {
  const at = (path: string) => `repos/${repository}/actions/variables${path}`;
  return {
    async list() {
      const data = await api.rest('GET', at('?per_page=100'));
      return checked(
        isVariables,
        jsonField(data, 'variables'),
        'the repository variables'
      ).map(({ name, value }) => ({ name, value }));
    },
    async enable(enabled) {
      await api.rest('PATCH', at('/FACTORY_ENABLED'), {
        name: 'FACTORY_ENABLED',
        value: String(enabled),
      });
    },
  };
}
