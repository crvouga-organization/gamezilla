import type { PicomatchOptions } from 'picomatch';

type GlobOptions = PicomatchOptions & { lookbehinds?: boolean };
declare const glob: {
  any(
    input: string,
    patterns: string | readonly string[],
    options?: GlobOptions
  ): boolean;
  makeRe(pattern: string, options?: GlobOptions): RegExp;
  capture(
    pattern: string,
    input: string,
    options?: GlobOptions
  ): string[] | null;
};
export = glob;
