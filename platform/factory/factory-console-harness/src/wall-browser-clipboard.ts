// @io-wall-ok platform
import type { Clipboard } from '@platform/factory-console-shared/console-ports';

export const browserClipboard: Clipboard = {
  copy: (text) => navigator.clipboard.writeText(text),
};
