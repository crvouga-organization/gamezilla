// @io-wall-ok filesystem platform

import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { miseWhere } from '@platform/formal-tools-server/tool-run';

export const APALACHE_VERSION = '0.56.1';

const INSTALL_HINT = `run \`mise install\` at the repo root (mise.toml pins Apalache ${APALACHE_VERSION} as http:apalache and the JVM it needs), or set APALACHE_HOME to an Apalache ${APALACHE_VERSION} distribution`;

type Env = Readonly<Record<string, string | undefined>>;

function jar(home: string): string {
  return join(home, 'lib', 'apalache.jar');
}

export function resolveApalache(
  env: Env
): { readonly home: string } | { readonly error: string } {
  const fromEnv = env['APALACHE_HOME'];
  const home =
    fromEnv !== undefined && fromEnv.length > 0
      ? fromEnv
      : miseWhere(import.meta.dir, 'http:apalache');
  if (home === null) {
    return {
      error: `quint verify: Apalache is not installed — ${INSTALL_HINT}`,
    };
  }
  if (!existsSync(jar(home))) {
    return {
      error: `quint verify: no Apalache at ${jar(home)} — ${INSTALL_HINT}`,
    };
  }
  return { home };
}

function pathWithJava(path: string, platform: NodeJS.Platform): string {
  const java = miseWhere(import.meta.dir, 'java');
  const binary = platform === 'win32' ? 'java.exe' : 'java';
  if (java === null || !existsSync(join(java, 'bin', binary))) return path;
  return `${join(java, 'bin')}${delimiter}${path}`;
}

export function apalacheServerArgs(input: {
  readonly home: string;
  readonly port: number;
  readonly env: Env;
  readonly tmpdir: string;
}): string[] {
  const words = (value: string | undefined) =>
    (value ?? '').split(/\s+/).filter((word) => word !== '');
  const jvm = words(input.env['JVM_ARGS']);
  const heap = jvm.some((arg) => /-Xmx|-XX:MaxRAMPercentage/.test(arg))
    ? []
    : ['-Xmx4096m'];
  const gc = words(input.env['JVM_GC_ARGS']);
  return [
    ...jvm,
    ...heap,
    ...(gc.length > 0
      ? gc
      : [
          '-XX:+UseG1GC',
          '-XX:G1PeriodicGCInterval=600000',
          '-XX:+G1PeriodicGCInvokesConcurrent',
        ]),
    `-Djava.io.tmpdir=${input.tmpdir}`,
    '-jar',
    jar(input.home),
    'server',
    `--port=${String(input.port)}`,
  ];
}

export function privateQuintHome(dir: string): string {
  const home = join(dir, 'quint-home');
  mkdirSync(home, { recursive: true });
  return home;
}

const NO_NETWORK = 'http://127.0.0.1:9';
const LOCAL = '127.0.0.1,localhost';

export function verifyEnv(input: {
  readonly env: Env;
  readonly quintHome: string;
  readonly platform?: NodeJS.Platform;
}): Record<string, string> {
  const platform = input.platform ?? process.platform;
  const env: Record<string, string> = {};
  let path = '';
  for (const [name, value] of Object.entries(input.env)) {
    if (value === undefined) continue;
    const isPath =
      platform === 'win32' ? name.toUpperCase() === 'PATH' : name === 'PATH';
    if (isPath) path = value;
    else env[name] = value;
  }
  return {
    ...env,
    PATH: pathWithJava(path, platform),
    QUINT_HOME: input.quintHome,
    HTTP_PROXY: NO_NETWORK,
    HTTPS_PROXY: NO_NETWORK,
    http_proxy: NO_NETWORK,
    https_proxy: NO_NETWORK,
    ALL_PROXY: NO_NETWORK,
    all_proxy: NO_NETWORK,
    NO_PROXY: LOCAL,
    no_proxy: LOCAL,
    no_grpc_proxy: LOCAL,
  };
}

export function prepareQuintTemp(cwd: string): string {
  const temporary = join(resolve(cwd), 'tmp');
  mkdirSync(temporary, { recursive: true });
  return temporary;
}

export function createSanyTemp(temporary: string): string {
  return mkdtempSync(join(temporary, 'SANY'));
}
