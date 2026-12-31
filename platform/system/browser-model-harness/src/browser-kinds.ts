import type { LostFolder } from './origin-files';
import type { Pace } from './pace';
import { EVEN_PACE } from './pace';

export type BrowserKind = {
  readonly hasSharedWorkers: boolean;
  readonly hasOriginFiles: boolean;
  readonly announcesFreezing: boolean;
  readonly announcesClosing: boolean;
  readonly keepsPages: boolean;
  readonly keepsLocksOfKeptPages: boolean;
  readonly tellsKeptPages: boolean;
  readonly cutsOffLeavingPages: boolean;
  readonly lostFolder: LostFolder;
  readonly savesAreasAfterMs: number;
  readonly pace: Pace;
};

export const CHROMIUM: BrowserKind = {
  hasSharedWorkers: true,
  hasOriginFiles: true,
  announcesFreezing: true,
  announcesClosing: false,
  keepsPages: true,
  tellsKeptPages: true,
  keepsLocksOfKeptPages: true,
  cutsOffLeavingPages: false,
  lostFolder: 'NotFoundError',
  savesAreasAfterMs: 5_000,
  pace: EVEN_PACE,
};

export const FIREFOX: BrowserKind = {
  hasSharedWorkers: true,
  hasOriginFiles: true,
  announcesFreezing: false,
  announcesClosing: false,
  keepsPages: true,
  tellsKeptPages: false,
  keepsLocksOfKeptPages: false,
  cutsOffLeavingPages: true,
  lostFolder: 'UnknownError',
  savesAreasAfterMs: 5_000,
  pace: EVEN_PACE,
};

export const LINUX_WEBKIT: BrowserKind = {
  hasSharedWorkers: true,
  hasOriginFiles: false,
  announcesFreezing: false,
  announcesClosing: false,
  keepsPages: false,
  tellsKeptPages: false,
  keepsLocksOfKeptPages: false,
  cutsOffLeavingPages: false,
  lostFolder: 'NotFoundError',
  savesAreasAfterMs: 0,
  pace: EVEN_PACE,
};

// Model a persistent mobile web session. A hidden page can be suspended
// without a freeze event, even while its worker holds an open database.
export const MOBILE_WEBKIT: BrowserKind = {
  ...LINUX_WEBKIT,
  hasOriginFiles: true,
  keepsPages: true,
  cutsOffLeavingPages: true,
};
