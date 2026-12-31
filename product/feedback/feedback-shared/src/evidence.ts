import type { ScreenshotFile } from './screenshots';
import type { ScreenBox } from './types';

export type ScreenshotAnnotationMark = {
  readonly box: ScreenBox;
  readonly label?: string | undefined;
};

export type ScreenshotOptions = {
  readonly highlight?: ScreenBox | undefined;
  readonly marks?: readonly ScreenshotAnnotationMark[] | undefined;
  readonly signal?: AbortSignal | undefined;
};

export type ScreenshotPort = {
  capture(options?: ScreenshotOptions): Promise<ScreenshotFile | null>;
};

export type ImageNormalizationInput = {
  readonly name: string;
  readonly contentType: string;
  readonly size: number;
  blob(): Promise<Blob>;
};

export type ImageNormalizationOptions = {
  readonly maxBytes: number;
  readonly maxDimension?: number | undefined;
  readonly signal?: AbortSignal | undefined;
};

export type ImageNormalizationPort = {
  normalize(
    file: ImageNormalizationInput,
    options: ImageNormalizationOptions
  ): Promise<ScreenshotFile | null>;
};

export type VideoCompressionInput = {
  readonly name: string;
  readonly contentType: string;
  readonly size: number;
  blob(): Promise<Blob>;
};

export type VideoCompressionOptions = {
  readonly maxBytes: number;
  readonly signal?: AbortSignal | undefined;
};

export type CompressedVideo = {
  readonly name: string;
  readonly contentType: string;
  readonly bytes: Uint8Array;
};

export type VideoCompressionPort = {
  compress(
    file: VideoCompressionInput,
    options: VideoCompressionOptions
  ): Promise<CompressedVideo | null>;
};

export const DEFAULT_MAX_DIMENSION = 1920;
export const JPEG_QUALITIES = [0.86, 0.72, 0.56] as const;

export type EvidenceMediaPort = {
  read(
    source: Blob,
    signal?: AbortSignal
  ): Promise<Uint8Array<ArrayBuffer> | null>;
  decodeNative(
    source: string,
    signal?: AbortSignal
  ): Promise<Uint8Array<ArrayBuffer> | null>;
  png(source: Blob): Promise<Blob | null>;
  jpeg(
    source: Blob,
    background: string,
    options: ImageNormalizationOptions
  ): Promise<ScreenshotFile | null>;
};
