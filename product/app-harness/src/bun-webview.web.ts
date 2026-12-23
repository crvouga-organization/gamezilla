import type {
  Ports,
  Runtime,
} from '@platform/harness-shared/runtime-types';

import type { BunWebviewRuntimeOptions } from './bun-webview';
import type { ProductExtra } from './ports';

export function bunWebviewRuntime(
  _opts: BunWebviewRuntimeOptions
): Runtime<Ports & ProductExtra> {
  throw new Error('bun-webview runtime is Node-only');
}
