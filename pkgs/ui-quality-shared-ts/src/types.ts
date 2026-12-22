import type { ActFailure } from '@pkgs/a11y-shared-ts/act-rule';
import type { ProbePoint } from '@pkgs/a11y-shared-ts/geometry-audit';
import type { GeometrySnapshot } from '@pkgs/a11y-shared-ts/geometry-snapshot';
import type { UxStructure } from './ux-structure';

export type PixelBox = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type RgbaColor = {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
};

export type RawRgbaFrame = {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
};

export type DomElementBox = PixelBox & {
  readonly label: string;
  readonly component: string;
  readonly role: string;
};

export type TextContrastSample = {
  readonly target: string;
  readonly text: string;
  readonly rect: PixelBox;
  readonly bgRect?: PixelBox;
  readonly fontSizePx: number;
  readonly fontWeight: number;
  readonly color: RgbaColor;
  readonly isDisabled: boolean;
  readonly isControl: boolean;
};

export type SurfaceSeparationSample = {
  readonly target: string;
  readonly kind: 'modal' | 'surface';
  readonly rect: PixelBox;
  readonly hasBorderOrShadow: boolean;
};

export type BrokenImageSample = {
  readonly target: string;
  readonly src: string;
  readonly rect: PixelBox;
};

export type BrokenSvgSample = {
  readonly target: string;
  readonly reason: string;
  readonly rect: PixelBox;
};

export type RuntimeSignals = {
  readonly pageErrors: readonly string[];
  readonly consoleErrors: readonly string[];
  readonly consoleWarnings: readonly string[];
  readonly failedRequests: readonly {
    readonly url: string;
    readonly status: number;
    readonly resourceType: string;
  }[];
  readonly brokenImages: readonly BrokenImageSample[];
  readonly brokenSvgs: readonly BrokenSvgSample[];
  readonly unloadedFonts: readonly string[];
  readonly visibleTextChunks: readonly {
    readonly target: string;
    readonly text: string;
    readonly isCode?: boolean;
  }[];
};

export type TypographySample = {
  readonly target: string;
  readonly kind: 'badge' | 'chip' | 'tab' | 'button';
  readonly text: string;
  readonly lineCount: number;
  readonly lineHeightPx: number;
  readonly inCommandBar?: boolean;
  readonly overflowing?: boolean;
  readonly rect: PixelBox;
};

export type KeyValueRowSample = {
  readonly target: string;
  readonly valueText: string;
  readonly rowWidth: number;
  readonly valueWidth: number;
  readonly valueLineCount: number;
  readonly rect: PixelBox;
};

export type ScreenCapture = {
  readonly key: string;
  readonly storyId: string;
  readonly title: string;
  readonly storyName: string;
  readonly width: number;
  readonly height: number;
  readonly pixels: RawRgbaFrame;
  readonly domElements: readonly DomElementBox[];
  readonly geometrySnapshot: GeometrySnapshot | null;
  readonly probePoints: readonly ProbePoint[];
  readonly probeResults: readonly string[];
  readonly a11yFailures: readonly ActFailure[];
  readonly structure: UxStructure;
  readonly textSamples: readonly TextContrastSample[];
  readonly surfaceSamples: readonly SurfaceSeparationSample[];
  readonly runtimeSignals: RuntimeSignals;
  readonly typographySamples: readonly TypographySample[];
  readonly keyValueRows: readonly KeyValueRowSample[];
};

export const VIOLATION_CATEGORIES = [
  'layout',
  'a11y',
  'contrast',
  'runtime',
  'typography',
  'structure',
] as const;

export type ViolationCategory = (typeof VIOLATION_CATEGORIES)[number];

export type Violation = {
  readonly category: ViolationCategory;
  readonly rule: string;
  readonly target: string;
  readonly detail: string;
  readonly rect?: PixelBox;
};

export type FixtureWarning = {
  readonly rule: 'empty-canvas-fixture';
  readonly detail: string;
  readonly nonBgInkRatio: number;
};

export type ScreenStage1Result = {
  readonly violations: readonly Violation[];
  readonly warnings: readonly FixtureWarning[];
  readonly nonBgInkRatio: number;
};

export type DefectFeedbackItem = {
  readonly tag: string;
  readonly category: string;
  readonly tip: string;
  readonly score: number;
  readonly delta: number;
  readonly zScore?: number;
  readonly corpusMedian?: number;
  readonly triggered: boolean;
};

export type DefectCalibrationEntry = {
  readonly median: number;
  readonly scale: number;
};

export type DefectCalibrationMap = Readonly<
  Record<string, DefectCalibrationEntry>
>;

export type PatchHotspot = PixelBox & {
  readonly heat: number;
  readonly topTag: string;
};

export type HighlightedElement = DomElementBox & {
  readonly heat: number;
  readonly peakHeat: number;
  readonly topTag: string;
};

export type VisualMetrics = {
  readonly score: number;
  readonly rawScore: number;
  readonly poorScore: number;
  readonly margin: number;
  readonly crops: number;
  readonly nonBgInkRatio: number;
  readonly feedbackWords: readonly DefectFeedbackItem[];
  readonly highlightedElements: readonly HighlightedElement[];
  readonly hotspots: readonly PatchHotspot[];
  readonly baselineScore?: number;
  readonly delta?: number;
  readonly rawDelta?: number;
};

export type VlmCritiqueIssue = {
  readonly severity: 'critical' | 'major' | 'minor';
  readonly category: string;
  readonly element: string;
  readonly description: string;
  readonly suggestion: string;
};

export type VlmCritique = {
  readonly model: string;
  readonly summary: string;
  readonly overallScore: number;
  readonly issues: readonly VlmCritiqueIssue[];
};

export type PresetMode = 'full' | 'pr' | 'targeted';

export type ScreenTimings = {
  readonly navMs: number;
  readonly readyMs: number;
  readonly fontsMs: number;
  readonly domMs: number;
  readonly geometryMs: number;
  readonly screenshotMs: number;
  readonly cropMs: number;
  readonly inferenceWaitMs: number;
  readonly totalMs: number;
};

export type CropBox = {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
};
