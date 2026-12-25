import { defineConfig } from '@lingui/conf';
import rootConfig, { LINGUI_JSX_MACRO_PACKAGES } from './lingui.config';

const RUNTIME = '@platform/lingui-solid-client/runtime';

export default defineConfig({
  ...rootConfig,
  macro: {
    ...rootConfig.macro,
    jsxPackage: [...LINGUI_JSX_MACRO_PACKAGES],
    jsxRuntime: 'solid',
  },
  runtimeConfigModule: {
    Trans: [RUNTIME, 'Trans'],
    useLingui: [RUNTIME, 'useLingui'],
  },
});
