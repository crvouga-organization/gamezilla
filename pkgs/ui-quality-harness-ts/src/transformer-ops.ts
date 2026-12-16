import {
  type ExternalTensorRef,
  float32Bytes,
  int64Bytes,
  ONNX_DTYPE_FLOAT,
  ONNX_DTYPE_INT64,
  type OnnxInitializer,
  type OnnxNode,
} from './onnx-proto';

export type WeightLocationMap = ReadonlyMap<
  string,
  {
    readonly shape: readonly number[];
    readonly external: ExternalTensorRef;
  }
>;

export type WeightSpec = {
  readonly name: string;
  readonly shape: readonly number[];
};

export type GraphState = {
  readonly nodes: OnnxNode[];
  readonly initializers: OnnxInitializer[];
  readonly added: Set<string>;
  readonly weights: WeightLocationMap;
};

export type TransformerConfig = {
  readonly prefix: string;
  readonly embedDim: number;
  readonly heads: number;
  readonly layers: number;
  readonly causalMask?: string;
};

export type LinearArgs = {
  readonly input: string;
  readonly weight: string;
  readonly bias: string | null;
  readonly tag: string;
};

export const CLIP_DIMS = {
  visionEmbed: 768,
  visionMlp: 3072,
  visionHeads: 12,
  visionLayers: 12,
  patchSize: 32,
  imageSize: 224,
  patchCount: 49,
  visionSeqLen: 50,
  textEmbed: 512,
  textMlp: 2048,
  textHeads: 8,
  textLayers: 12,
  vocabSize: 49_408,
  maxPos: 77,
  projection: 512,
} as const;

const HEAD_DIM = 64;
const ATTN_SCALE = 1 / Math.sqrt(HEAD_DIM);
const LAYER_NORM_EPS = 1e-5;
const QUICK_GELU_ALPHA = 1.702;

export function createGraphState(weights: WeightLocationMap): GraphState {
  return { nodes: [], initializers: [], added: new Set(), weights };
}

export function addWeight(
  state: GraphState,
  name: string,
  dimsOverride?: readonly number[]
): string {
  if (state.added.has(name)) return name;
  const entry = state.weights.get(name);
  if (!entry) throw new Error(`Missing ONNX external weight ${name}`);
  state.added.add(name);
  state.initializers.push({
    name,
    dims: dimsOverride ?? entry.shape,
    dataType: ONNX_DTYPE_FLOAT,
    external: entry.external,
  });
  return name;
}

export function addFloatConst(
  state: GraphState,
  name: string,
  dims: readonly number[],
  values: readonly number[]
): string {
  if (state.added.has(name)) return name;
  state.added.add(name);
  state.initializers.push({
    name,
    dims,
    dataType: ONNX_DTYPE_FLOAT,
    rawData: float32Bytes(values),
  });
  return name;
}

export function addInt64Const(
  state: GraphState,
  name: string,
  dims: readonly number[],
  values: readonly number[]
): string {
  if (state.added.has(name)) return name;
  state.added.add(name);
  state.initializers.push({
    name,
    dims,
    dataType: ONNX_DTYPE_INT64,
    rawData: int64Bytes(values),
  });
  return name;
}

export function addNode(state: GraphState, node: OnnxNode): string {
  state.nodes.push(node);
  const output = node.outputs[0];
  if (!output) throw new Error(`Node ${node.name} has no output`);
  return output;
}

export function addLayerNorm(
  state: GraphState,
  input: string,
  prefix: string,
  tag: string
): string {
  const scale = addWeight(state, `${prefix}.weight`);
  const bias = addWeight(state, `${prefix}.bias`);
  return addNode(state, {
    opType: 'LayerNormalization',
    name: `${tag}_ln`,
    inputs: [input, scale, bias],
    outputs: [`${tag}_ln_out`],
    attributes: [
      { name: 'axis', type: 'int', value: -1 },
      { name: 'epsilon', type: 'float', value: LAYER_NORM_EPS },
    ],
  });
}

export function addLinear(state: GraphState, args: LinearArgs): string {
  const weight = addWeight(state, args.weight);
  const transposed = addNode(state, {
    opType: 'Transpose',
    name: `${args.tag}_wt`,
    inputs: [weight],
    outputs: [`${args.tag}_wt_out`],
    attributes: [{ name: 'perm', type: 'ints', values: [1, 0] }],
  });
  const matmul = addNode(state, {
    opType: 'MatMul',
    name: `${args.tag}_mm`,
    inputs: [args.input, transposed],
    outputs: [`${args.tag}_mm_out`],
  });
  if (args.bias === null) return matmul;
  const bias = addWeight(state, args.bias);
  return addNode(state, {
    opType: 'Add',
    name: `${args.tag}_add`,
    inputs: [matmul, bias],
    outputs: [`${args.tag}_out`],
  });
}

function projectAttentionHead(
  state: GraphState,
  opts: {
    readonly input: string;
    readonly attnPrefix: string;
    readonly proj: 'q_proj' | 'k_proj' | 'v_proj';
    readonly perm: readonly number[];
    readonly splitShape: string;
    readonly tag: string;
  }
): string {
  const lin = addLinear(state, {
    input: opts.input,
    weight: `${opts.attnPrefix}.${opts.proj}.weight`,
    bias: `${opts.attnPrefix}.${opts.proj}.bias`,
    tag: `${opts.tag}_${opts.proj}`,
  });
  const reshaped = addNode(state, {
    opType: 'Reshape',
    name: `${opts.tag}_${opts.proj}_rs`,
    inputs: [lin, opts.splitShape],
    outputs: [`${opts.tag}_${opts.proj}_rs_out`],
  });
  return addNode(state, {
    opType: 'Transpose',
    name: `${opts.tag}_${opts.proj}_tp`,
    inputs: [reshaped],
    outputs: [`${opts.tag}_${opts.proj}_tp_out`],
    attributes: [{ name: 'perm', type: 'ints', values: opts.perm }],
  });
}

function addAttentionOutput(
  state: GraphState,
  opts: {
    readonly scores: string;
    readonly v: string;
    readonly attnPrefix: string;
    readonly embedDim: number;
    readonly tag: string;
  }
): string {
  const mergeShape = addInt64Const(
    state,
    `c_merge_${String(opts.embedDim)}`,
    [3],
    [0, 0, opts.embedDim]
  );
  const probs = addNode(state, {
    opType: 'Softmax',
    name: `${opts.tag}_sm`,
    inputs: [opts.scores],
    outputs: [`${opts.tag}_sm_out`],
    attributes: [{ name: 'axis', type: 'int', value: -1 }],
  });
  const ctx = addNode(state, {
    opType: 'MatMul',
    name: `${opts.tag}_ctx`,
    inputs: [probs, opts.v],
    outputs: [`${opts.tag}_ctx_out`],
  });
  const ctxT = addNode(state, {
    opType: 'Transpose',
    name: `${opts.tag}_ctx_tp`,
    inputs: [ctx],
    outputs: [`${opts.tag}_ctx_tp_out`],
    attributes: [{ name: 'perm', type: 'ints', values: [0, 2, 1, 3] }],
  });
  const merged = addNode(state, {
    opType: 'Reshape',
    name: `${opts.tag}_merge`,
    inputs: [ctxT, mergeShape],
    outputs: [`${opts.tag}_merge_out`],
  });
  return addLinear(state, {
    input: merged,
    weight: `${opts.attnPrefix}.out_proj.weight`,
    bias: `${opts.attnPrefix}.out_proj.bias`,
    tag: `${opts.tag}_out_proj`,
  });
}

function computeAttentionScores(
  state: GraphState,
  opts: {
    readonly q: string;
    readonly k: string;
    readonly causalMask?: string;
    readonly tag: string;
  }
): string {
  const scaleConst = addFloatConst(state, 'c_attn_scale', [], [ATTN_SCALE]);
  const qk = addNode(state, {
    opType: 'MatMul',
    name: `${opts.tag}_qk`,
    inputs: [opts.q, opts.k],
    outputs: [`${opts.tag}_qk_out`],
  });
  const scaled = addNode(state, {
    opType: 'Mul',
    name: `${opts.tag}_scale`,
    inputs: [qk, scaleConst],
    outputs: [`${opts.tag}_scale_out`],
  });
  if (!opts.causalMask) return scaled;
  return addNode(state, {
    opType: 'Add',
    name: `${opts.tag}_mask`,
    inputs: [scaled, opts.causalMask],
    outputs: [`${opts.tag}_mask_out`],
  });
}

function addSelfAttention(
  state: GraphState,
  opts: {
    readonly input: string;
    readonly layerPrefix: string;
    readonly config: TransformerConfig;
    readonly tag: string;
  }
): string {
  const attnPrefix = `${opts.layerPrefix}.self_attn`;
  const splitShape = addInt64Const(
    state,
    `c_split_${String(opts.config.heads)}`,
    [4],
    [0, 0, opts.config.heads, HEAD_DIM]
  );
  const base = { input: opts.input, attnPrefix, splitShape, tag: opts.tag };
  const q = projectAttentionHead(state, {
    ...base,
    proj: 'q_proj',
    perm: [0, 2, 1, 3],
  });
  const k = projectAttentionHead(state, {
    ...base,
    proj: 'k_proj',
    perm: [0, 2, 3, 1],
  });
  const v = projectAttentionHead(state, {
    ...base,
    proj: 'v_proj',
    perm: [0, 2, 1, 3],
  });
  const scores = computeAttentionScores(state, {
    q,
    k,
    ...(opts.config.causalMask ? { causalMask: opts.config.causalMask } : {}),
    tag: opts.tag,
  });
  return addAttentionOutput(state, {
    scores,
    v,
    attnPrefix,
    embedDim: opts.config.embedDim,
    tag: opts.tag,
  });
}

function addMlp(
  state: GraphState,
  input: string,
  layerPrefix: string,
  tag: string
): string {
  const alpha = addFloatConst(state, 'c_qgelu_alpha', [], [QUICK_GELU_ALPHA]);
  const fc1 = addLinear(state, {
    input,
    weight: `${layerPrefix}.mlp.fc1.weight`,
    bias: `${layerPrefix}.mlp.fc1.bias`,
    tag: `${tag}_fc1`,
  });
  const scaled = addNode(state, {
    opType: 'Mul',
    name: `${tag}_qgelu_mul`,
    inputs: [fc1, alpha],
    outputs: [`${tag}_qgelu_mul_out`],
  });
  const gate = addNode(state, {
    opType: 'Sigmoid',
    name: `${tag}_qgelu_sig`,
    inputs: [scaled],
    outputs: [`${tag}_qgelu_sig_out`],
  });
  const activated = addNode(state, {
    opType: 'Mul',
    name: `${tag}_qgelu`,
    inputs: [fc1, gate],
    outputs: [`${tag}_qgelu_out`],
  });
  return addLinear(state, {
    input: activated,
    weight: `${layerPrefix}.mlp.fc2.weight`,
    bias: `${layerPrefix}.mlp.fc2.bias`,
    tag: `${tag}_fc2`,
  });
}

export function addTransformerEncoder(
  state: GraphState,
  initial: string,
  config: TransformerConfig
): string {
  let hidden = initial;
  for (let layer = 0; layer < config.layers; layer++) {
    const layerPrefix = `${config.prefix}.encoder.layers.${String(layer)}`;
    const tag = `${config.prefix}_l${String(layer)}`;
    const norm1 = addLayerNorm(
      state,
      hidden,
      `${layerPrefix}.layer_norm1`,
      `${tag}_ln1`
    );
    const attn = addSelfAttention(state, {
      input: norm1,
      layerPrefix,
      config,
      tag: `${tag}_attn`,
    });
    const res1 = addNode(state, {
      opType: 'Add',
      name: `${tag}_res1`,
      inputs: [hidden, attn],
      outputs: [`${tag}_res1_out`],
    });
    const norm2 = addLayerNorm(
      state,
      res1,
      `${layerPrefix}.layer_norm2`,
      `${tag}_ln2`
    );
    const mlp = addMlp(state, norm2, layerPrefix, `${tag}_mlp`);
    hidden = addNode(state, {
      opType: 'Add',
      name: `${tag}_res2`,
      inputs: [res1, mlp],
      outputs: [`${tag}_res2_out`],
    });
  }
  return hidden;
}

export function layerWeightSpecs(
  prefix: string,
  layers: number,
  embedDim: number,
  mlpDim: number
): WeightSpec[] {
  const out: WeightSpec[] = [];
  for (let layer = 0; layer < layers; layer++) {
    const p = `${prefix}.encoder.layers.${String(layer)}`;
    out.push(
      { name: `${p}.layer_norm1.weight`, shape: [embedDim] },
      { name: `${p}.layer_norm1.bias`, shape: [embedDim] },
      { name: `${p}.layer_norm2.weight`, shape: [embedDim] },
      { name: `${p}.layer_norm2.bias`, shape: [embedDim] },
      { name: `${p}.self_attn.q_proj.weight`, shape: [embedDim, embedDim] },
      { name: `${p}.self_attn.q_proj.bias`, shape: [embedDim] },
      { name: `${p}.self_attn.k_proj.weight`, shape: [embedDim, embedDim] },
      { name: `${p}.self_attn.k_proj.bias`, shape: [embedDim] },
      { name: `${p}.self_attn.v_proj.weight`, shape: [embedDim, embedDim] },
      { name: `${p}.self_attn.v_proj.bias`, shape: [embedDim] },
      { name: `${p}.self_attn.out_proj.weight`, shape: [embedDim, embedDim] },
      { name: `${p}.self_attn.out_proj.bias`, shape: [embedDim] },
      { name: `${p}.mlp.fc1.weight`, shape: [mlpDim, embedDim] },
      { name: `${p}.mlp.fc1.bias`, shape: [mlpDim] },
      { name: `${p}.mlp.fc2.weight`, shape: [embedDim, mlpDim] },
      { name: `${p}.mlp.fc2.bias`, shape: [embedDim] }
    );
  }
  return out;
}
