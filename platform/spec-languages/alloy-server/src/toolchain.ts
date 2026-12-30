// @io-wall-ok process environment
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { javaCommand } from './java-command';

const INSTALL_HINT =
  'run `mise install` (Alloy 6 and Java are pinned in mise.toml), or set ALLOY_JAR and JAVA_HOME';

type Toolchain = { readonly java: string; readonly jar: string };

function miseWhere(tool: string): string | null {
  const result = spawnSync('mise', ['where', tool], { encoding: 'utf8' });
  if (result.status !== 0 || typeof result.stdout !== 'string') return null;
  const dir = result.stdout.trim();
  return dir.length === 0 ? null : dir;
}

function resolveJar(exists: (path: string) => boolean): string {
  const fromEnv = process.env['ALLOY_JAR'];
  const dir = fromEnv === undefined ? miseWhere('http:alloy') : null;
  const jar = fromEnv ?? (dir === null ? null : join(dir, 'alloy.jar'));
  if (jar === null || !exists(jar)) {
    throw new Error(
      `alloy: no Alloy jar${jar === null ? '' : ` at ${jar}`} — ${INSTALL_HINT}`
    );
  }
  return jar;
}

function resolveJava(exists: (path: string) => boolean): string {
  const home = process.env['JAVA_HOME'];
  const explicit =
    home === undefined || home.length === 0 ? null : join(home, 'bin', 'java');
  const dir = explicit === null ? miseWhere('java') : null;
  return javaCommand(
    {
      explicit,
      managed: dir === null ? null : join(dir, 'bin', 'java'),
      onPath: Bun.which('java'),
    },
    exists
  );
}

export function resolveToolchain(exists: (path: string) => boolean): Toolchain {
  return { jar: resolveJar(exists), java: resolveJava(exists) };
}
