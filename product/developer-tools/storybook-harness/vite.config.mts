import { linguiMacro } from '@product/app-shell-vite-server/lingui-macro';
import solid from '@solidjs/vite-plugin';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [linguiMacro(), solid()],
});
