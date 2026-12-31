import {
  arrayOf,
  checked,
  isString,
  jsonField,
  objectOf,
} from '@platform/factory-shared/checked-shape';
import type { Settings } from '@platform/factory-shared/operations-ports';
import type { GitHubApi } from './api';
import type { GitHubConfig } from './github-config';

const isVariables = arrayOf(objectOf({ name: isString, value: isString }));

export function settings(
  api: GitHubApi,
  repository: string,
  config: GitHubConfig
): Settings {
  const shown = (name: string) =>
    config.shownVariables.some((prefix) => name.startsWith(prefix));
  const at = (path: string) => `repos/${repository}/actions/variables${path}`;
  return {
    async list() {
      const data = await api.rest('GET', at('?per_page=100'));
      return checked(
        isVariables,
        jsonField(data, 'variables'),
        'the repository variables'
      ).flatMap(({ name, value }) => {
        if (name === config.enabledVariable)
          return [{ name, value, role: 'enabled' as const }];
        return shown(name) ? [{ name, value }] : [];
      });
    },
    async enable(enabled) {
      await api.rest('PATCH', at(`/${config.enabledVariable}`), {
        name: config.enabledVariable,
        value: String(enabled),
      });
    },
  };
}
