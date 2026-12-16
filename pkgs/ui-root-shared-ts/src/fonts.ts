import { fontWeight } from './scale';
import { resolvedFonts } from './sizes.ts';

export { OPENING_FONT_PRELOAD_PATTERN } from './colors-types';

export type FontStacks = {
  sans: string;
  display: string;
  mono: string;
};

export const fonts: FontStacks = resolvedFonts;

export const OPENING_FONT_WAIT_MS = 400;

export type OpeningTimers<Handle = unknown> = {
  readonly setTimeout: (fn: () => void, ms: number) => Handle;
  readonly clearTimeout: (id: Handle) => void;
};

type OpeningFonts = Pick<FontFaceSet, 'load' | 'ready'> & {
  readonly check?: FontFaceSet['check'];
};

function openingFontSpecs(): readonly string[] {
  const [body] = fonts.sans.split(',', 1);
  const [display] = fonts.display.split(',', 1);
  return [
    ...Object.values(fontWeight).map((weight) => `${weight} 16px ${body}`),
    `${fontWeight.semibold} 16px ${display}`,
  ];
}

function allFontsLoaded(
  faces: OpeningFonts,
  specs: readonly string[]
): boolean {
  if (typeof faces.check !== 'function') return false;
  return specs.every((spec) => faces.check?.(spec) === true);
}

export function finishOpeningAfterFonts<Handle>(options: {
  readonly fonts: OpeningFonts | undefined;
  readonly timers: OpeningTimers<Handle>;
  readonly finish: () => void;
}): (() => void) | undefined {
  if (options.fonts === undefined) {
    options.finish();
    return undefined;
  }
  const faces = options.fonts;
  const specs = openingFontSpecs();
  if (allFontsLoaded(faces, specs)) {
    options.finish();
    return undefined;
  }
  let settled = false;
  const finish = (): void => {
    if (settled) return;
    settled = true;
    options.finish();
  };
  const requested = specs.map((spec) => faces.load(spec));
  const giveUp = options.timers.setTimeout(finish, OPENING_FONT_WAIT_MS);
  const finishAndStopWaiting = (): void => {
    options.timers.clearTimeout(giveUp);
    finish();
  };
  void Promise.allSettled(requested).then(
    finishAndStopWaiting,
    finishAndStopWaiting
  );
  return () => {
    settled = true;
    options.timers.clearTimeout(giveUp);
  };
}
