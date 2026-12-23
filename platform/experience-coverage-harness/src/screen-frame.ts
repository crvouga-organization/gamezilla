import { evaluateScreenStage1 } from '@platform/ui-quality-shared/evaluate';
import type { RawRgbaFrame } from '@platform/ui-quality-shared/types';
import sharp from 'sharp';
import type { CapturedStoryFrame } from './browser-pool';
import type { ManifestScenario } from './manifest';
export async function decodePixels(
  pngBuffer: Uint8Array
): Promise<RawRgbaFrame> {
  const decoded = await sharp(pngBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = decoded.info;
  if (width <= 0 || height <= 0) {
    throw new Error('Captured screenshot has invalid dimensions');
  }
  const rgba = new Uint8Array(
    decoded.data.buffer,
    decoded.data.byteOffset,
    decoded.data.byteLength
  );
  return { width, height, data: rgba };
}

export function runStage1ForFrame(
  scenario: ManifestScenario,
  frame: CapturedStoryFrame,
  prepared: { pixels: RawRgbaFrame }
) {
  return evaluateScreenStage1({
    key: scenario.key,
    storyId: scenario.storyId,
    title: scenario.title,
    storyName: scenario.storyName,
    width: scenario.width,
    height: scenario.height,
    pixels: prepared.pixels,
    domElements: frame.domBundle.domElements,
    geometrySnapshot: frame.geometrySnapshot,
    probePoints: frame.probePoints,
    probeResults: frame.probeResults,
    a11yFailures: frame.a11yFailures,
    structure: frame.structure,
    textSamples: frame.domBundle.textSamples,
    surfaceSamples: frame.domBundle.surfaceSamples,
    runtimeSignals: frame.runtimeSignals,
    typographySamples: frame.domBundle.typographySamples,
    keyValueRows: frame.domBundle.keyValueRows,
  });
}
