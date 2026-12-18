import type { PresetMode } from './types';

export type VisualScenario = {
  readonly width: number;
  readonly height: number;
  readonly suffix: string;
  readonly globals: Readonly<Record<string, string>>;
};

export function formFactorForWidth(
  width: number
): 'mobile' | 'tablet' | 'desktop' {
  if (width <= 480) return 'mobile';
  if (width <= 900) return 'tablet';
  return 'desktop';
}

const VIEWPORT_PHONE = { width: 390, height: 844 } as const;
const VIEWPORT_TABLET = { width: 768, height: 1024 } as const;
const VIEWPORT_DESKTOP = { width: 1440, height: 900 } as const;
const MIN_DESKTOP_WIDTH = 1024;

const SPACE_STORY_VIEWPOINTS = [
  'host',
  'hostControl',
  'hostMirror',
  'hostOffline',
  'guest',
  'guestMirror',
  'guestHostOffline',
] as const;

const SPACE_GAMES = [
  'light-cycles',
  'chess',
  'hearts',
  'battleship',
  'word-tiles',
] as const;

type StoryGlobalsMatrix = Readonly<Record<string, readonly string[]>>;

const GLOBALS_MATRICES: Readonly<Record<string, StoryGlobalsMatrix>> = {
  'space-choosing--screen': {
    spaceGame: ['light-cycles'],
    spaceViewpoint: SPACE_STORY_VIEWPOINTS,
  },
  'space-setting-up--screen': {
    spaceGame: SPACE_GAMES,
    spaceViewpoint: SPACE_STORY_VIEWPOINTS,
  },
  'space-in-game--screen': {
    spaceGame: SPACE_GAMES,
    spaceViewpoint: SPACE_STORY_VIEWPOINTS,
  },
  'space-person-menu--viewpoint': {
    spaceGame: ['light-cycles'],
    spaceViewpoint: SPACE_STORY_VIEWPOINTS,
  },
  'screens-space-home--viewpoint': {
    spaceGame: ['light-cycles'],
    spaceViewpoint: SPACE_STORY_VIEWPOINTS,
  },
  'screens-space-device-control--viewpoint': {
    spaceGame: ['light-cycles'],
    spaceViewpoint: SPACE_STORY_VIEWPOINTS,
  },
  'screens-spaces-members-viewpoint--viewpoint': {
    spaceGame: ['light-cycles'],
    spaceViewpoint: SPACE_STORY_VIEWPOINTS,
  },
};

function expandGlobals(
  matrix: StoryGlobalsMatrix | undefined
): Readonly<Record<string, string>>[] {
  return Object.entries(matrix ?? {}).reduce<Record<string, string>[]>(
    (acc, [name, values]) =>
      acc.flatMap((combo) =>
        values.map((value) => ({ ...combo, [name]: value }))
      ),
    [{}]
  );
}

export type UiTheme = 'dark' | 'light';

export function parseThemesArg(raw: string | undefined): readonly UiTheme[] {
  if (!raw) return ['dark'];
  const parsed: UiTheme[] = [];
  for (const token of raw.split(',')) {
    const t = token.trim().toLowerCase();
    if ((t === 'dark' || t === 'light') && !parsed.includes(t)) parsed.push(t);
  }
  return parsed.length > 0 ? parsed : ['dark'];
}

function withTheme(scenario: VisualScenario, theme: UiTheme): VisualScenario {
  if (theme === 'dark') return scenario;
  return {
    ...scenario,
    suffix: `${scenario.suffix}-${theme}`,
    globals: { ...scenario.globals, theme },
  };
}

export function expandVisualScenarios(
  story: {
    readonly id: string;
    readonly title?: string;
    readonly tags?: readonly string[];
  },
  themes: readonly UiTheme[] = ['dark']
): VisualScenario[] {
  const responsive =
    /^(templates|layouts|screens|space)-/.test(story.id) ||
    story.title?.startsWith('Screens/') === true ||
    story.title?.startsWith('Templates/') === true ||
    story.tags?.includes('viewport-responsive') === true;
  const widths: number[] = responsive
    ? [VIEWPORT_PHONE.width, VIEWPORT_DESKTOP.width]
    : [VIEWPORT_PHONE.width];
  if (story.id.startsWith('layouts-appframe')) {
    widths.push(VIEWPORT_TABLET.width);
  }
  const heights: Record<number, number> = {
    [VIEWPORT_PHONE.width]: VIEWPORT_PHONE.height,
    [VIEWPORT_TABLET.width]: VIEWPORT_TABLET.height,
    [VIEWPORT_DESKTOP.width]: VIEWPORT_DESKTOP.height,
  };
  const desktopOnly = story.tags?.includes('viewport-desktop') === true;
  const native = story.tags?.includes('viewport-native-height') === true;
  const base = widths
    .filter((width) => !desktopOnly || width >= MIN_DESKTOP_WIDTH)
    .flatMap((width) =>
      expandGlobals(GLOBALS_MATRICES[story.id]).map((globals) => ({
        width,
        globals,
      }))
    )
    .map(({ width, globals }) => ({
      width,
      height: native
        ? (heights[width] ?? VIEWPORT_PHONE.height)
        : VIEWPORT_PHONE.height,
      suffix: [
        width === VIEWPORT_PHONE.width ? '' : `-${String(width)}`,
        ...Object.values(globals).map((value) => `-${value}`),
      ].join(''),
      globals,
    }));
  const activeThemes = themes.length > 0 ? themes : (['dark'] as const);
  return base.flatMap((scenario) =>
    activeThemes.map((theme) => withTheme(scenario, theme))
  );
}

export type PresetConfig = {
  readonly preset: PresetMode;
  readonly scope: 'screens' | 'all';
  readonly thumbnails: number;
  readonly vlmTopK: number;
  readonly regressionThreshold: number;
  readonly useChangedFiles: boolean;
};

export function resolvePresetConfig(preset: PresetMode): PresetConfig {
  switch (preset) {
    case 'full':
      return {
        preset: 'full',
        scope: 'screens',
        thumbnails: 24,
        vlmTopK: 10,
        regressionThreshold: 0.05,
        useChangedFiles: false,
      };
    case 'pr':
      return {
        preset: 'pr',
        scope: 'screens',
        thumbnails: 12,
        vlmTopK: 8,
        regressionThreshold: 0.04,
        useChangedFiles: true,
      };
    case 'targeted':
      return {
        preset: 'targeted',
        scope: 'screens',
        thumbnails: 10,
        vlmTopK: 5,
        regressionThreshold: 0.05,
        useChangedFiles: false,
      };
  }
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '');
}

function packageRootOf(path: string): string | null {
  const match = /^((?:apps|libs|pkgs)\/[^/]+)\//.exec(path);
  return match?.[1] ?? null;
}

function dirOf(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx >= 0 ? path.slice(0, idx) : '';
}

export function matchChangedStoryIds(
  changedFiles: readonly string[],
  stories: readonly { readonly id: string; readonly importPath: string }[]
): Set<string> {
  const normalizedChanged = changedFiles.map(normalizePath);
  const directFiles = new Set(normalizedChanged);
  const changedDirs = new Set(
    normalizedChanged.map(dirOf).filter((dir) => dir.length > 0)
  );
  const changedPackages = new Set(
    normalizedChanged
      .map(packageRootOf)
      .filter((pkg): pkg is string => pkg !== null)
  );
  const matched = new Set<string>();
  for (const story of stories) {
    const storyPath = normalizePath(story.importPath);
    const storyDir = dirOf(storyPath);
    const storyPkg = packageRootOf(storyPath);
    if (
      directFiles.has(storyPath) ||
      changedDirs.has(storyDir) ||
      (storyPkg !== null && changedPackages.has(storyPkg))
    ) {
      matched.add(story.id);
    }
  }
  return matched;
}
