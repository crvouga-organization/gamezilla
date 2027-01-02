import { writeFileSync } from 'node:fs';
import base from './vite.config.mts';
export default (env: never) => {
  const c = (base as (e: never) => Record<string, unknown>)(env) as { plugins: unknown[] };
  (c as any).build = { ...(c as any).build, sourcemap: process.env.ZZ_MAP ? 'hidden' : (c as any).build?.sourcemap };
  c.plugins = [...c.plugins, {
    name: 'zz-report', enforce: 'post',
    outputOptions(o: any) { if (process.env.ZZ_MAP) return { ...o, sourcemap: 'hidden' }; return o; },
    generateBundle(_o: unknown, bundle: Record<string, { type: string; fileName: string; modules?: Record<string, { renderedLength: number }> }>) {
      const rows: string[] = [];
      for (const chunk of Object.values(bundle)) if (chunk.type === 'chunk') for (const [id, m] of Object.entries(chunk.modules ?? {})) rows.push(`${m.renderedLength}\t${chunk.fileName}\t${id}`);
      writeFileSync(process.env.ZZ_OUT!, rows.join('\n'));
    },
  }];
  return c;
};
