import { addons } from 'storybook/manager-api';
import { create } from 'storybook/theming';

addons.setConfig({
  theme: create({ base: 'dark', brandTitle: 'Design system' }),
  enableShortcuts: true,
  sidebar: {
    collapsedRoots: [
      'screens',
      'templates',
      'organisms',
      'molecules',
      'atoms',
      'foundations',
    ],
  },
});
