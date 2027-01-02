import { deferredModule } from '@platform/async-shared/deferred';
import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { createKvState, useKvOptional } from '@platform/kv-client/solid';
import { enumKvCodec } from '@platform/kv-shared/kv-state-codec';
import { defineContext } from '@platform/solid-context-client/define-context';
import type { BreakpointName } from '@platform/ui-shared/breakpoints';
import { getBreakpoint } from '@platform/ui-shared/breakpoints';
import {
  COLOR_PALETTES,
  CSS_VAR_COLORS,
} from '@platform/ui-shared/color-palette';
import {
  type ColorScheme,
  type ColorTokens,
  DOCUMENT_BACKGROUND_COLORS,
  DOCUMENT_THEME_ATTRIBUTE,
  THEME_PREFERENCE_STORAGE_KEY,
  THEME_PREFERENCE_VALUE_ATTR,
  type ThemePreference,
} from '@platform/ui-shared/colors-types';
import type { FontStacks } from '@platform/ui-shared/fonts';
import { fonts } from '@platform/ui-shared/fonts';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  createSignal,
  type ParentProps,
  Show,
  untrack,
  useContext,
} from 'solid-js';
import { createMediaQuery } from '../media-query';
import { observeElementResize } from '../observe-element-resize';

// Touch press feedback only matters once someone touches the screen, so it
// loads after the opening screen instead of with it.
const PRESS_FEEDBACK = deferredModule(() => import('../press-feedback'));

function installTouchFeedbackSoon(doc: Document): () => void {
  let live = true;
  let release: (() => void) | undefined;
  PRESS_FEEDBACK.load().then(
    (feedback) => {
      if (live) release = feedback.installNativeTouchFeedback(doc);
    },
    () => undefined
  );
  return () => {
    live = false;
    release?.();
  };
}

export const UI_CUES = [
  'press',
  'press-primary',
  'press-secondary',
  'press-destructive',
  'tab',
  'forward',
  'back',
  'page-forward',
  'page-back',
  'modal-open',
  'modal-close',
  'menu-open',
  'expand',
  'collapse',
  'pick',
  'choose',
  'toggle-on',
  'toggle-off',
  'check-on',
  'check-off',
  'tick',
  'commit',
  'step-up',
  'step-down',
  'picker-open',
  'picker-select',
  'validation-error',
  'validation-success',
  'success',
  'error',
  'warning',
  'info',
  'confirm',
  'cancel',
  'retry',
  'toast',
  'copy',
  'delete',
  'drop-accepted',
  'drop-rejected',
  'archive',
  'space-joined',
  'space-left',
  'friend-request-sent',
  'friend-request-accepted',
  'friend-request-declined',
  'notification',
  'connection-lost',
  'connection-restored',
  'space-person-joined',
  'space-person-left',
  'friend-online',
  'friend-offline',
] as const;

export type UiCue = (typeof UI_CUES)[number];

export type UiCuePort = (cue: UiCue) => void;

const UiCueContext = defineContext<UiCuePort>('UiCue');

export const UiCueProvider: (
  props: ParentProps<{ readonly value: UiCuePort }>
) => JSX.Element = UiCueContext.Provider;

export type UiCueChoice = UiCue | 'none';

export function emitCue(port: UiCuePort, choice: UiCueChoice): void {
  if (choice !== 'none') port(choice);
}

const silentCue: UiCuePort = () => undefined;

export function useUiCue(): UiCuePort {
  return UiCueContext.useOptional() ?? silentCue;
}

export type CompanionSoundPreference = {
  readonly muted: Accessor<boolean>;
  readonly setMuted: (next: boolean | ((prev: boolean) => boolean)) => void;
  readonly silenced: Accessor<boolean>;
  readonly ready: Accessor<boolean>;
};

const CompanionSoundContext =
  defineContext<CompanionSoundPreference>('CompanionSound');
export const CompanionSoundProvider = CompanionSoundContext.Provider;
export const useOptionalCompanionSound = CompanionSoundContext.useOptional;

export function useValidationCue(invalid: Accessor<boolean>): void {
  const cue = useUiCue();
  createSteadyEffect(invalid, (now, was) => {
    if (was === undefined || now === was) return;
    cue(now ? 'validation-error' : 'validation-success');
  });
}

export type ThemeLayout = {
  width: number;
  height: number;
};

export type ThemeTokens = {
  colors: ColorTokens;
  palette: Accessor<ColorTokens>;
  colorScheme: Accessor<ColorScheme>;
  fonts: FontStacks;
};

export type ThemePreferenceValue = {
  readonly preference: Accessor<ThemePreference>;
  readonly colorScheme: Accessor<ColorScheme>;
  readonly setPreference: (next: ThemePreference) => void;
};

export type ThemeLayoutValue = {
  layout: Accessor<ThemeLayout>;
  breakpoint: Accessor<BreakpointName>;
};

export type Theme = ThemeTokens & ThemeLayoutValue;

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const ReducedMotionContext = createContext<Accessor<boolean> | null>(null);
const ThemeTokensContext = createContext<ThemeTokens | null>(null);
const ThemePreferenceContext = createContext<ThemePreferenceValue | null>(null);
const ThemeLayoutContext = createContext<ThemeLayoutValue | null>(null);
const LIGHT_QUERY = '(prefers-color-scheme: light)';
const COLOR_SCHEME_ROW_KEY = asKeyword(THEME_PREFERENCE_STORAGE_KEY);
const COLOR_SCHEME_VALUE_ATTR = asKeyword(THEME_PREFERENCE_VALUE_ATTR);
const COLOR_SCHEME_VALUES = ['dark', 'light', 'system'] as const;
const COLOR_SCHEME_CODEC = enumKvCodec<ThemePreference>(
  COLOR_SCHEME_VALUE_ATTR,
  COLOR_SCHEME_VALUES
);

export type ThemeProviderProps = {
  /** An injected device preference; browser CSS also follows the system preference. */
  reducedMotion?: boolean | undefined;
  /** Pin light, dark, or system appearance instead of reading ambient storage. */
  colorScheme?: ThemePreference | undefined;
  /** Independent roots follow the document without owning it when unpinned. */
  manageDocumentTheme?: boolean | undefined;
  /** Keep overlay roots transparent while retaining theme tokens. */
  transparent?: boolean | undefined;
  /**
   * Fixed host size for environments without layout (tests). When omitted the
   * host is measured with `ResizeObserver`.
   */
  fixedLayout?: ThemeLayout | undefined;
  children: JSX.Element;
};

function paintedScheme(): ColorScheme | undefined {
  if (typeof document === 'undefined') return undefined;
  const scheme = document.documentElement.getAttribute(
    DOCUMENT_THEME_ATTRIBUTE
  );
  return scheme === 'light' || scheme === 'dark' ? scheme : undefined;
}

function observeDocumentScheme(
  enabled: Accessor<boolean>
): Accessor<ColorScheme | undefined> {
  const [scheme, setScheme] = createSignal(paintedScheme());
  createSteadyEffect(enabled, (follow) => {
    if (
      !follow ||
      typeof document === 'undefined' ||
      typeof MutationObserver === 'undefined'
    )
      return undefined;
    setScheme(paintedScheme());
    const observer = new MutationObserver(() => setScheme(paintedScheme()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [DOCUMENT_THEME_ATTRIBUTE],
    });
    return () => observer.disconnect();
  });
  return scheme;
}

function mirrorDocumentTheme(
  scheme: ColorScheme,
  preference: ThemePreference
): () => void {
  const root = document.documentElement;
  const previousTheme = root.getAttribute('data-theme');
  const previousPref = root.getAttribute('data-theme-preference');
  const meta = document.querySelector('meta[name="theme-color"]');
  const previousColor = meta?.getAttribute('content') ?? null;
  root.setAttribute('data-theme', scheme);
  root.setAttribute('data-theme-preference', preference);
  meta?.setAttribute('content', DOCUMENT_BACKGROUND_COLORS[scheme]);
  return () => {
    if (previousTheme === null) root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', previousTheme);
    if (previousPref === null) root.removeAttribute('data-theme-preference');
    else root.setAttribute('data-theme-preference', previousPref);
    if (meta !== null) {
      if (previousColor === null) meta.removeAttribute('content');
      else meta.setAttribute('content', previousColor);
    }
  };
}

function createThemePreferenceState(
  props: ThemeProviderProps,
  parent: ThemePreferenceValue | null
): {
  readonly preference: Accessor<ThemePreference>;
  readonly setPreference: (next: ThemePreference) => void;
  readonly settled: Accessor<boolean>;
} {
  const initialExplicit = untrack(() => props.colorScheme);
  const kv = useKvOptional();
  if (parent === null && initialExplicit === undefined && kv !== undefined) {
    const [settled, setSettled] = createSignal(false);
    const [stored, setStored] = createKvState<ThemePreference>({
      key: COLOR_SCHEME_ROW_KEY,
      default: 'system',
      codec: COLOR_SCHEME_CODEC,
      onHydrated: () => setSettled(true),
    });
    const setPreference = (next: ThemePreference): void => {
      setSettled(true);
      setStored(next);
    };
    return { preference: stored, setPreference, settled };
  }
  if (parent !== null && initialExplicit === undefined) {
    return {
      preference: parent.preference,
      setPreference: parent.setPreference,
      settled: () => true,
    };
  }
  const [local, setLocal] = createSteadySignal<ThemePreference>(
    () => props.colorScheme ?? 'system'
  );
  return { preference: local, setPreference: setLocal, settled: () => true };
}

function pageLayout(): ThemeLayout {
  if (typeof document === 'undefined') return { width: 0, height: 0 };
  const { clientWidth, clientHeight } = document.documentElement;
  return { width: clientWidth, height: clientHeight };
}

function createHostLayout(
  host: () => HTMLElement | undefined,
  fixed: ThemeLayout | undefined
): Accessor<ThemeLayout> {
  const [layout, setLayout] = createSignal<ThemeLayout>(fixed ?? pageLayout());
  if (fixed !== undefined || typeof ResizeObserver === 'undefined') {
    return layout;
  }
  createSteadyEffect(host, (el) => {
    if (el === undefined) return undefined;
    const apply = (entry?: ResizeObserverEntry): void => {
      const box = entry?.borderBoxSize[0];
      const next =
        box !== undefined
          ? { width: box.inlineSize, height: box.blockSize }
          : (() => {
              const rect = el.getBoundingClientRect();
              return { width: rect.width, height: rect.height };
            })();
      setLayout((prev) =>
        prev.width === next.width && prev.height === next.height ? prev : next
      );
    };
    apply();
    return observeElementResize(el, apply);
  });
  return layout;
}

function useDocumentThemeSync(
  isRoot: boolean,
  manage: Accessor<boolean>,
  colorScheme: Accessor<ColorScheme>,
  preference: Accessor<ThemePreference>
): void {
  if (!isRoot) return;
  createSteadyEffect(
    () =>
      typeof document === 'undefined' || !manage()
        ? undefined
        : { scheme: colorScheme(), preference: preference() },
    (next) =>
      next === undefined
        ? undefined
        : mirrorDocumentTheme(next.scheme, next.preference)
  );
}

function followsDocumentTheme(props: ThemeProviderProps, isRoot: boolean) {
  return (
    isRoot &&
    props.manageDocumentTheme === false &&
    props.colorScheme === undefined
  );
}

function createResolvedScheme(
  props: ThemeProviderProps,
  isRoot: boolean,
  parent: ThemePreferenceValue | null
): {
  readonly preference: Accessor<ThemePreference>;
  readonly colorScheme: Accessor<ColorScheme>;
  readonly setPreference: (next: ThemePreference) => void;
} {
  const painted = isRoot ? paintedScheme() : undefined;
  const documentScheme = observeDocumentScheme(() =>
    followsDocumentTheme(props, isRoot)
  );
  const prefersLight = createMediaQuery(LIGHT_QUERY);
  const { preference, setPreference, settled } = createThemePreferenceState(
    props,
    parent
  );
  const colorScheme = createMemo((): ColorScheme => {
    const inherited = followsDocumentTheme(props, isRoot)
      ? documentScheme()
      : undefined;
    if (inherited !== undefined) return inherited;
    const active = settled() ? preference() : (painted ?? preference());
    if (active !== 'system') return active;
    return prefersLight() ? 'light' : 'dark';
  });
  return { preference, colorScheme, setPreference };
}

/**
 * Supply production design tokens and responsive layout context to a component tree.
 * @summary Provide theme tokens and responsive layout context
 */
export function ThemeProvider(props: ThemeProviderProps): JSX.Element {
  const isRoot = useContext(ThemeTokensContext) === null;
  const fixed = untrack(() => ({ layout: props.fixedLayout }));
  const parentPreference = useContext(ThemePreferenceContext);
  const parentReducedMotion = useContext(ReducedMotionContext);
  const prefersReducedMotion = createMediaQuery(REDUCED_MOTION_QUERY);
  const reducedMotion: Accessor<boolean> = () =>
    props.reducedMotion ?? parentReducedMotion?.() ?? prefersReducedMotion();
  const preferenceValue = createResolvedScheme(props, isRoot, parentPreference);
  const { colorScheme } = preferenceValue;
  const palette = createMemo(() => COLOR_PALETTES[colorScheme()]);
  useDocumentThemeSync(
    isRoot,
    () => props.manageDocumentTheme !== false,
    colorScheme,
    preferenceValue.preference
  );

  const tokens: ThemeTokens = {
    colors: CSS_VAR_COLORS,
    palette,
    colorScheme,
    fonts,
  };
  const [host, setHost] = createSignal<HTMLElement>();
  createSteadyEffect(host, (element) =>
    element === undefined
      ? undefined
      : installTouchFeedbackSoon(element.ownerDocument)
  );
  const layout = createHostLayout(host, fixed.layout);
  const breakpoint = createMemo(() => getBreakpoint(layout().width));

  return (
    <ReducedMotionContext value={reducedMotion}>
      <ThemePreferenceContext value={preferenceValue}>
        <ThemeTokensContext value={tokens}>
          <ThemeLayoutContext value={{ layout, breakpoint }}>
            <div
              ref={setHost}
              class={[
                'themeHost',
                {
                  'bg-transparent': props.transparent === true,
                  'bg-none': props.transparent === true,
                },
              ]}
              data-theme={
                followsDocumentTheme(props, isRoot) ? undefined : colorScheme()
              }
              data-reduced-motion={reducedMotion() ? 'true' : undefined}
              data-component="ThemeProvider"
            >
              {props.children}
            </div>
          </ThemeLayoutContext>
        </ThemeTokensContext>
      </ThemePreferenceContext>
    </ReducedMotionContext>
  );
}

export function useOptionalColorScheme(): Accessor<ColorScheme> | undefined {
  return useContext(ThemePreferenceContext)?.colorScheme;
}

export function useOptionalReducedMotion(): Accessor<boolean> | undefined {
  return useContext(ReducedMotionContext) ?? undefined;
}

export function useThemeTokens(): ThemeTokens {
  const ctx = useContext(ThemeTokensContext);
  if (ctx === null) {
    throw new Error(
      'ThemeTokens: provider missing — wrap the tree with ThemeProvider'
    );
  }
  return ctx;
}

export function useThemePreference(): ThemePreferenceValue {
  const ctx = useContext(ThemePreferenceContext);
  if (ctx === null) {
    throw new Error(
      'ThemePreference: provider missing — wrap the tree with ThemeProvider'
    );
  }
  return ctx;
}

export function useThemeLayout(): ThemeLayoutValue {
  const layout = useContext(ThemeLayoutContext);
  if (layout === null) throw new Error('Layout requires a ThemeProvider');
  return layout;
}

export function useOptionalThemeLayout(): ThemeLayoutValue | null {
  return useContext(ThemeLayoutContext);
}

export function useOptionalBreakpoint():
  | ThemeLayoutValue['breakpoint']
  | undefined {
  return useContext(ThemeLayoutContext)?.breakpoint;
}

function FrozenThemeLayout(props: {
  readonly parent: ThemeLayoutValue;
  readonly active: Accessor<boolean>;
  readonly children: JSX.Element;
}): JSX.Element {
  const layout = createMemo<ThemeLayout>((prev) =>
    props.active()
      ? props.parent.layout()
      : (prev ?? untrack(props.parent.layout))
  );
  const breakpoint = createMemo<BreakpointName>((prev) =>
    props.active()
      ? props.parent.breakpoint()
      : (prev ?? untrack(props.parent.breakpoint))
  );
  return (
    <ThemeLayoutContext value={{ layout, breakpoint }}>
      {props.children}
    </ThemeLayoutContext>
  );
}

/** Freeze `ThemeLayoutContext` updates while a keep-alive pane is hidden, catching up immediately on activation. */
export function FreezeThemeLayout(props: {
  readonly active: Accessor<boolean>;
  readonly children: JSX.Element;
}): JSX.Element {
  const parent = useContext(ThemeLayoutContext);
  return (
    <Show when={parent} fallback={props.children}>
      {(value) => (
        <FrozenThemeLayout active={() => props.active()} parent={value()}>
          {props.children}
        </FrozenThemeLayout>
      )}
    </Show>
  );
}

export function useTheme(): Theme {
  return { ...useThemeTokens(), ...useThemeLayout() };
}
