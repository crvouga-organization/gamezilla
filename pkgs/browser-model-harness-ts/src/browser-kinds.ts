export type BrowserKind = {
  readonly hasSharedWorkers: boolean;
  readonly hasOriginFiles: boolean;
  readonly announcesFreezing: boolean;
  readonly announcesClosing: boolean;
  readonly keepsPages: boolean;
  readonly keepsLocksOfKeptPages: boolean;
  readonly cutsOffLeavingPages: boolean;
  readonly savesAreasAfterMs: number;
};

export const CHROMIUM: BrowserKind = {
  hasSharedWorkers: true,
  hasOriginFiles: true,
  announcesFreezing: true,
  announcesClosing: false,
  keepsPages: true,
  keepsLocksOfKeptPages: true,
  cutsOffLeavingPages: false,
  savesAreasAfterMs: 5_000,
};

export const FIREFOX: BrowserKind = {
  hasSharedWorkers: true,
  hasOriginFiles: true,
  announcesFreezing: false,
  announcesClosing: false,
  keepsPages: true,
  keepsLocksOfKeptPages: false,
  cutsOffLeavingPages: true,
  savesAreasAfterMs: 5_000,
};

export const LINUX_WEBKIT: BrowserKind = {
  hasSharedWorkers: true,
  hasOriginFiles: false,
  announcesFreezing: false,
  announcesClosing: false,
  keepsPages: false,
  keepsLocksOfKeptPages: false,
  cutsOffLeavingPages: false,
  savesAreasAfterMs: 0,
};
