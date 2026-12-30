// @io-wall-ok process platform
import { availableParallelism, homedir } from 'node:os';

export const hostRuntime = Object.freeze({
  get availableParallelism() {
    return availableParallelism();
  },
  get homeDirectory() {
    return homedir();
  },
  get platform() {
    return process.platform;
  },
  get arch() {
    return process.arch;
  },
  get execPath() {
    return process.execPath;
  },
});

export function scriptShellArgv(
  command: string,
  platform: NodeJS.Platform = hostRuntime.platform
): readonly string[] {
  return platform === 'win32'
    ? [hostRuntime.execPath, 'exec', command]
    : ['sh', '-c', command];
}
