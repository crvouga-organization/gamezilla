import { describe, expect, test } from 'bun:test';
import * as ort from 'onnxruntime-node';
import {
  buildClipTextOnnx,
  buildClipVisionOnnx,
  requiredTextWeights,
  requiredVisionWeights,
} from '../src/model-graphs';
import {
  encodeOnnxModel,
  float32Bytes,
  ONNX_DTYPE_FLOAT,
} from '../src/onnx-proto';
import {
  parseSafetensorsHeader,
  requireFloat32Tensor,
} from '../src/safetensors';
import {
  CLIP_BOS_TOKEN_ID,
  CLIP_CONTEXT_LENGTH,
  CLIP_EOS_TOKEN_ID,
  createClipTokenizer,
} from '../src/tokenizer';
import type { WeightLocationMap, WeightSpec } from '../src/transformer-ops';

function mockWeightMap(
  specs: readonly WeightSpec[],
  location: string
): WeightLocationMap {
  const map = new Map<
    string,
    {
      readonly shape: readonly number[];
      readonly external: {
        readonly location: string;
        readonly offset: number;
        readonly length: number;
      };
    }
  >();
  let offset = 0;
  for (const spec of specs) {
    const length = spec.shape.reduce((prod, dim) => prod * dim, 4);
    map.set(spec.name, {
      shape: spec.shape,
      external: { location, offset, length },
    });
    offset += length;
  }
  return map;
}

function buildAddAndNormGraph(): Uint8Array {
  return encodeOnnxModel({
    name: 'add_and_ln',
    inputs: [{ name: 'x', elemType: ONNX_DTYPE_FLOAT, dims: ['batch', 4] }],
    outputs: [{ name: 'y', elemType: ONNX_DTYPE_FLOAT, dims: ['batch', 4] }],
    initializers: [
      {
        name: 'bias',
        dims: [4, 1],
        dataType: ONNX_DTYPE_FLOAT,
        rawData: float32Bytes([1, 2, 3, 4]),
      },
      {
        name: 'scale',
        dims: [4],
        dataType: ONNX_DTYPE_FLOAT,
        rawData: float32Bytes([1, 1, 1, 1]),
      },
      {
        name: 'ln_bias',
        dims: [4],
        dataType: ONNX_DTYPE_FLOAT,
        rawData: float32Bytes([0, 0, 0, 0]),
      },
    ],
    nodes: [
      {
        opType: 'Transpose',
        name: 'tp_bias',
        inputs: ['bias'],
        outputs: ['bias_row'],
        attributes: [{ name: 'perm', type: 'ints', values: [1, 0] }],
      },
      {
        opType: 'Add',
        name: 'add_bias',
        inputs: ['x', 'bias_row'],
        outputs: ['added'],
      },
      {
        opType: 'LayerNormalization',
        name: 'norm',
        inputs: ['added', 'scale', 'ln_bias'],
        outputs: ['y'],
        attributes: [
          { name: 'axis', type: 'int', value: -1 },
          { name: 'epsilon', type: 'float', value: 1e-5 },
        ],
      },
    ],
  });
}

describe('onnx-proto + onnxruntime-node', () => {
  test('executes a pure-TS encoded opset-17 graph in onnxruntime-node', async () => {
    const session = await ort.InferenceSession.create(buildAddAndNormGraph(), {
      executionProviders: ['cpu'],
    });
    try {
      const input = new ort.Tensor(
        'float32',
        Float32Array.from([0, 0, 0, 0]),
        [1, 4]
      );
      const out = await session.run({ x: input });
      const y = out['y'];
      expect(y?.data).toBeInstanceOf(Float32Array);
      if (!(y?.data instanceof Float32Array)) return;
      expect(y.data[0]).toBeCloseTo(-1.3416, 3);
      expect(y.data[3]).toBeCloseTo(1.3416, 3);
    } finally {
      await session.release();
    }
  });

  test('builds complete CLIP vision and text ONNX graph definitions', () => {
    const visionSpecs = requiredVisionWeights();
    const textSpecs = requiredTextWeights();
    expect(visionSpecs).toHaveLength(200);
    expect(textSpecs).toHaveLength(197);
    const visionBytes = buildClipVisionOnnx(
      mockWeightMap(visionSpecs, 'uiclip-vision.onnx.data')
    );
    const textBytes = buildClipTextOnnx(
      mockWeightMap(textSpecs, 'uiclip-text.onnx.data')
    );
    expect(visionBytes.byteLength).toBeGreaterThan(20_000);
    expect(textBytes.byteLength).toBeGreaterThan(20_000);
  });
});

describe('safetensors header parser', () => {
  test('parses valid metadata and rejects shape mismatches', () => {
    const json = JSON.stringify({
      __metadata__: { format: 'pt' },
      'visual_projection.weight': {
        dtype: 'F32',
        shape: [512, 768],
        data_offsets: [0, 512 * 768 * 4],
      },
    });
    const payload = new TextEncoder().encode(json);
    const buffer = new Uint8Array(8 + payload.byteLength);
    new DataView(buffer.buffer).setBigUint64(
      0,
      BigInt(payload.byteLength),
      true
    );
    buffer.set(payload, 8);
    const header = parseSafetensorsHeader(buffer);
    expect(header.dataStart).toBe(8 + payload.byteLength);
    expect(
      requireFloat32Tensor(header, 'visual_projection.weight', [512, 768]).end
    ).toBe(512 * 768 * 4);
    expect(() =>
      requireFloat32Tensor(header, 'visual_projection.weight', [512, 512])
    ).toThrow(/Expected shape/);
  });
});

describe('clip tokenizer', () => {
  test('encodes BPE tokens with BOS/EOS framing and batch padding', () => {
    const vocab: Record<string, number> = {
      u: 10,
      'i</w>': 11,
      'ui</w>': 12,
      s: 20,
      c: 21,
      r: 22,
      e: 23,
      'n</w>': 24,
      sc: 25,
      'screen</w>': 26,
      '.</w>': 30,
    };
    const merges = [
      '#version: 0.2',
      'u i</w>',
      's c',
      'sc r',
      'scr e',
      'scre e',
      'scree n</w>',
    ].join('\n');
    const tokenizer = createClipTokenizer(vocab, merges);
    expect(tokenizer.encode('  UI   screen. ')).toEqual([
      CLIP_BOS_TOKEN_ID,
      12,
      26,
      30,
      CLIP_EOS_TOKEN_ID,
    ]);
    const batch = tokenizer.encodeBatch(['ui', 'ui screen.']);
    expect(batch.seqLen).toBe(5);
    expect(batch.inputIds[0]).toBe(BigInt(CLIP_BOS_TOKEN_ID));
    expect(batch.inputIds[4]).toBe(BigInt(CLIP_EOS_TOKEN_ID));
    const longText = Array.from({ length: 120 }, () => 'ui').join(' ');
    expect(tokenizer.encode(longText).length).toBeLessThanOrEqual(
      CLIP_CONTEXT_LENGTH
    );
  });
});
