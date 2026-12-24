import { expect, test } from 'bun:test';
import { linkSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  ensureUiClipModels,
  modelPathsOf,
  UICLIP_REVISION,
} from '../scripts/model-store';

test('a restored pair of files cannot stand in for the pinned vision model', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ui-vision-'));
  try {
    const paths = modelPathsOf(dir);
    mkdirSync(join(dir, 'vision'));
    writeFileSync(paths.visionOnnx, 'altered graph');
    writeFileSync(paths.visionData, 'altered weights');
    const load = () => ensureUiClipModels(dir, { visionOnly: true });
    await expect(load()).rejects.toThrow('digest mismatch: visionOnnx');
    linkSync(paths.visionOnnx, join(dir, 'alias'));
    await expect(load()).rejects.toThrow('Invalid UI model file');
  } finally {
    removeTree(dir);
  }
});

test('a local source must match the pinned weights before tensor decoding', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ui-source-'));
  try {
    writeFileSync(
      join(dir, 'model-' + UICLIP_REVISION.slice(0, 8) + '.safetensors'),
      'substituted'
    );
    await expect(ensureUiClipModels(dir)).rejects.toThrow(
      'digest mismatch: source'
    );
  } finally {
    removeTree(dir);
  }
});
