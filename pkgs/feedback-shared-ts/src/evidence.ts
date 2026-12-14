import type { ScreenBox, ScreenshotFile } from './types';

export type ScreenshotOptions = {
  readonly highlight?: ScreenBox | undefined;
  readonly signal?: AbortSignal | undefined;
};

export type ScreenshotPort = {
  capture(options?: ScreenshotOptions): Promise<ScreenshotFile | null>;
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
