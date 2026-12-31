// @io-wall-ok process environment
import { waitForHttp } from './free-port';
import { runSpecSuites } from './spec-suites';

process.env['HARNESS_MODE'] = 'real';
process.env['VITE_API_URL'] =
  process.env['VITE_API_URL'] ?? 'http://127.0.0.1:8787';
process.env['STATIC_WEB_PORT'] = process.env['STATIC_WEB_PORT'] ?? '5173';
process.env['HARNESS_WEB_ORIGIN'] =
  process.env['HARNESS_WEB_ORIGIN'] ?? 'http://127.0.0.1:5173';
process.env['HARNESS_WITH_DOM'] = '0';

const origin = process.env['HARNESS_WEB_ORIGIN'];
const pkgRoot = `${import.meta.dir}/..`;

async function runMaxSuites(): Promise<number> {
  const web = Bun.spawn(['bun', './scripts/serve-max-web.ts'], {
    cwd: pkgRoot,
    stdout: 'inherit',
    stderr: 'inherit',
    env: process.env,
  });
  try {
    await waitForHttp(origin);
    return await runSpecSuites(
      {
        ...process.env,
        HARNESS_PRELOAD: `${pkgRoot}/src/real-stack-preload.ts`,
      },
      process.argv.slice(2)
    );
  } finally {
    web.kill();
  }
}

process.exit(await runMaxSuites());
