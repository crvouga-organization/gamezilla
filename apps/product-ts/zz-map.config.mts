import { defineConfig } from 'vite';
import base from './vite.config.mts';
export default defineConfig(async (env) => {
  const c = await (base as (e: typeof env) => any)(env);
  const plugins = c.plugins.flat(5).filter((p: any) => p && p.name !== 'artifact-protection');
  return { ...c, plugins, build: { ...c.build, sourcemap: true, outDir: process.env.MAP_OUT } };
});
