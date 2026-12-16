import {
  encodeOnnxModel,
  ONNX_DTYPE_FLOAT,
  ONNX_DTYPE_INT64,
} from './onnx-proto';
import {
  addFloatConst,
  addInt64Const,
  addLayerNorm,
  addLinear,
  addNode,
  addTransformerEncoder,
  addWeight,
  CLIP_DIMS,
  createGraphState,
  type GraphState,
  layerWeightSpecs,
  type WeightLocationMap,
  type WeightSpec,
} from './transformer-ops';

function addPatchEmbeddings(state: GraphState): string {
  const patchWeight = addWeight(
    state,
    'vision_model.embeddings.patch_embedding.weight'
  );
  const conv = addNode(state, {
    opType: 'Conv',
    name: 'v_patch_conv',
    inputs: ['pixel_values', patchWeight],
    outputs: ['v_patch_conv_out'],
    attributes: [
      {
        name: 'kernel_shape',
        type: 'ints',
        values: [CLIP_DIMS.patchSize, CLIP_DIMS.patchSize],
      },
      {
        name: 'strides',
        type: 'ints',
        values: [CLIP_DIMS.patchSize, CLIP_DIMS.patchSize],
      },
    ],
  });
  const flatShape = addInt64Const(
    state,
    'c_patch_flat',
    [3],
    [0, CLIP_DIMS.visionEmbed, CLIP_DIMS.patchCount]
  );
  const flat = addNode(state, {
    opType: 'Reshape',
    name: 'v_patch_flat',
    inputs: [conv, flatShape],
    outputs: ['v_patch_flat_out'],
  });
  return addNode(state, {
    opType: 'Transpose',
    name: 'v_patch_tp',
    inputs: [flat],
    outputs: ['v_patch_tp_out'],
    attributes: [{ name: 'perm', type: 'ints', values: [0, 2, 1] }],
  });
}

function addVisionEmbeddings(state: GraphState): string {
  const patches = addPatchEmbeddings(state);
  const classEmb = addWeight(state, 'vision_model.embeddings.class_embedding', [
    1,
    1,
    CLIP_DIMS.visionEmbed,
  ]);
  const posEmb = addWeight(
    state,
    'vision_model.embeddings.position_embedding.weight'
  );
  const imgShape = addNode(state, {
    opType: 'Shape',
    name: 'v_img_shape',
    inputs: ['pixel_values'],
    outputs: ['v_img_shape_out'],
  });
  const zero1 = addInt64Const(state, 'c_i0_1', [1], [0]);
  const one1 = addInt64Const(state, 'c_i1_1', [1], [1]);
  const batchDim = addNode(state, {
    opType: 'Slice',
    name: 'v_batch_dim',
    inputs: [imgShape, zero1, one1, zero1],
    outputs: ['v_batch_dim_out'],
  });
  const clsTail = addInt64Const(
    state,
    'c_cls_tail',
    [2],
    [1, CLIP_DIMS.visionEmbed]
  );
  const clsTargetShape = addNode(state, {
    opType: 'Concat',
    name: 'v_cls_shape',
    inputs: [batchDim, clsTail],
    outputs: ['v_cls_shape_out'],
    attributes: [{ name: 'axis', type: 'int', value: 0 }],
  });
  const clsExpanded = addNode(state, {
    opType: 'Expand',
    name: 'v_cls_expand',
    inputs: [classEmb, clsTargetShape],
    outputs: ['v_cls_expand_out'],
  });
  const seq = addNode(state, {
    opType: 'Concat',
    name: 'v_concat_cls',
    inputs: [clsExpanded, patches],
    outputs: ['v_concat_cls_out'],
    attributes: [{ name: 'axis', type: 'int', value: 1 }],
  });
  return addNode(state, {
    opType: 'Add',
    name: 'v_add_pos',
    inputs: [seq, posEmb],
    outputs: ['v_emb_out'],
  });
}

function addVisionHeads(
  state: GraphState,
  encoded: string
): { readonly imageEmbeds: string; readonly patchEmbeds: string } {
  const postNorm = addLayerNorm(
    state,
    encoded,
    'vision_model.post_layernorm',
    'v_post'
  );
  const projected = addLinear(state, {
    input: postNorm,
    weight: 'visual_projection.weight',
    bias: null,
    tag: 'v_proj',
  });
  const clsIndex = addInt64Const(state, 'c_cls_idx', [], [0]);
  const imageEmbeds = addNode(state, {
    opType: 'Gather',
    name: 'v_cls_gather',
    inputs: [projected, clsIndex],
    outputs: ['image_embeds'],
    attributes: [{ name: 'axis', type: 'int', value: 1 }],
  });
  const one1 = addInt64Const(state, 'c_i1_1', [1], [1]);
  const seqEnd = addInt64Const(
    state,
    'c_v_seq_end',
    [1],
    [CLIP_DIMS.visionSeqLen]
  );
  const patchEmbeds = addNode(state, {
    opType: 'Slice',
    name: 'v_patch_slice',
    inputs: [projected, one1, seqEnd, one1],
    outputs: ['patch_embeds'],
  });
  return { imageEmbeds, patchEmbeds };
}

export function buildClipVisionOnnx(weights: WeightLocationMap): Uint8Array {
  const state = createGraphState(weights);
  const preNorm = addLayerNorm(
    state,
    addVisionEmbeddings(state),
    'vision_model.pre_layrnorm',
    'v_pre'
  );
  const encoded = addTransformerEncoder(state, preNorm, {
    prefix: 'vision_model',
    embedDim: CLIP_DIMS.visionEmbed,
    heads: CLIP_DIMS.visionHeads,
    layers: CLIP_DIMS.visionLayers,
  });
  const { imageEmbeds, patchEmbeds } = addVisionHeads(state, encoded);
  return encodeOnnxModel({
    name: 'uiclip_vision',
    inputs: [
      {
        name: 'pixel_values',
        elemType: ONNX_DTYPE_FLOAT,
        dims: ['batch', 3, CLIP_DIMS.imageSize, CLIP_DIMS.imageSize],
      },
    ],
    outputs: [
      {
        name: imageEmbeds,
        elemType: ONNX_DTYPE_FLOAT,
        dims: ['batch', CLIP_DIMS.projection],
      },
      {
        name: patchEmbeds,
        elemType: ONNX_DTYPE_FLOAT,
        dims: ['batch', CLIP_DIMS.patchCount, CLIP_DIMS.projection],
      },
    ],
    initializers: state.initializers,
    nodes: state.nodes,
  });
}

function addTextCausalMask(state: GraphState, seqScalar: string): string {
  const zeroS = addInt64Const(state, 'c_i0_s', [], [0]);
  const oneS = addInt64Const(state, 'c_i1_s', [], [1]);
  const axis0 = addInt64Const(state, 'c_ax0', [1], [0]);
  const axis1 = addInt64Const(state, 'c_ax1', [1], [1]);
  const axes01 = addInt64Const(state, 'c_ax01', [2], [0, 1]);
  const negInf = addFloatConst(state, 'c_neg_mask', [], [-1e9]);
  const zeroF = addFloatConst(state, 'c_zero_f', [], [0]);
  const range = addNode(state, {
    opType: 'Range',
    name: 't_seq_range',
    inputs: [zeroS, seqScalar, oneS],
    outputs: ['t_seq_range_out'],
  });
  const rows = addNode(state, {
    opType: 'Unsqueeze',
    name: 't_mask_rows',
    inputs: [range, axis1],
    outputs: ['t_mask_rows_out'],
  });
  const cols = addNode(state, {
    opType: 'Unsqueeze',
    name: 't_mask_cols',
    inputs: [range, axis0],
    outputs: ['t_mask_cols_out'],
  });
  const upper = addNode(state, {
    opType: 'Greater',
    name: 't_mask_gt',
    inputs: [cols, rows],
    outputs: ['t_mask_gt_out'],
  });
  const mask2d = addNode(state, {
    opType: 'Where',
    name: 't_mask_where',
    inputs: [upper, negInf, zeroF],
    outputs: ['t_mask_2d'],
  });
  return addNode(state, {
    opType: 'Unsqueeze',
    name: 't_mask_4d',
    inputs: [mask2d, axes01],
    outputs: ['t_causal_mask'],
  });
}

function addTextShapeNodes(state: GraphState): {
  readonly batchScalar: string;
  readonly seqScalar: string;
  readonly seqLen1: string;
} {
  const idsShape = addNode(state, {
    opType: 'Shape',
    name: 't_ids_shape',
    inputs: ['input_ids'],
    outputs: ['t_ids_shape_out'],
  });
  const zeroS = addInt64Const(state, 'c_t0_s', [], [0]);
  const oneS = addInt64Const(state, 'c_t1_s', [], [1]);
  const zero1 = addInt64Const(state, 'c_t0_1', [1], [0]);
  const one1 = addInt64Const(state, 'c_t1_1', [1], [1]);
  const two1 = addInt64Const(state, 'c_t2_1', [1], [2]);
  const batchScalar = addNode(state, {
    opType: 'Gather',
    name: 't_batch_s',
    inputs: [idsShape, zeroS],
    outputs: ['t_batch_s_out'],
    attributes: [{ name: 'axis', type: 'int', value: 0 }],
  });
  const seqScalar = addNode(state, {
    opType: 'Gather',
    name: 't_seq_s',
    inputs: [idsShape, oneS],
    outputs: ['t_seq_s_out'],
    attributes: [{ name: 'axis', type: 'int', value: 0 }],
  });
  const seqLen1 = addNode(state, {
    opType: 'Slice',
    name: 't_seq_1',
    inputs: [idsShape, one1, two1, zero1],
    outputs: ['t_seq_1_out'],
  });
  return { batchScalar, seqScalar, seqLen1 };
}

function addTextEmbeddings(state: GraphState): {
  readonly embedded: string;
  readonly batchScalar: string;
  readonly seqScalar: string;
} {
  const { batchScalar, seqScalar, seqLen1 } = addTextShapeNodes(state);
  const zero1 = addInt64Const(state, 'c_t0_1', [1], [0]);
  const tokWeight = addWeight(
    state,
    'text_model.embeddings.token_embedding.weight'
  );
  const posWeight = addWeight(
    state,
    'text_model.embeddings.position_embedding.weight'
  );
  const tokEmb = addNode(state, {
    opType: 'Gather',
    name: 't_tok_gather',
    inputs: [tokWeight, 'input_ids'],
    outputs: ['t_tok_emb'],
    attributes: [{ name: 'axis', type: 'int', value: 0 }],
  });
  const posSlice = addNode(state, {
    opType: 'Slice',
    name: 't_pos_slice',
    inputs: [posWeight, zero1, seqLen1, zero1],
    outputs: ['t_pos_slice_out'],
  });
  const embedded = addNode(state, {
    opType: 'Add',
    name: 't_add_pos',
    inputs: [tokEmb, posSlice],
    outputs: ['t_emb_out'],
  });
  return { embedded, batchScalar, seqScalar };
}

function addTextPooling(
  state: GraphState,
  finalNorm: string,
  batchScalar: string
): string {
  const zeroS = addInt64Const(state, 'c_t0_s', [], [0]);
  const oneS = addInt64Const(state, 'c_t1_s', [], [1]);
  const one1 = addInt64Const(state, 'c_t1_1', [1], [1]);
  const eotIdx = addNode(state, {
    opType: 'ArgMax',
    name: 't_eot_argmax',
    inputs: ['input_ids'],
    outputs: ['t_eot_idx'],
    attributes: [
      { name: 'axis', type: 'int', value: 1 },
      { name: 'keepdims', type: 'int', value: 0 },
      { name: 'select_last_index', type: 'int', value: 0 },
    ],
  });
  const batchRange = addNode(state, {
    opType: 'Range',
    name: 't_batch_range',
    inputs: [zeroS, batchScalar, oneS],
    outputs: ['t_batch_range_out'],
  });
  const batchCol = addNode(state, {
    opType: 'Unsqueeze',
    name: 't_batch_col',
    inputs: [batchRange, one1],
    outputs: ['t_batch_col_out'],
  });
  const eotCol = addNode(state, {
    opType: 'Unsqueeze',
    name: 't_eot_col',
    inputs: [eotIdx, one1],
    outputs: ['t_eot_col_out'],
  });
  const gatherIdx = addNode(state, {
    opType: 'Concat',
    name: 't_gather_idx',
    inputs: [batchCol, eotCol],
    outputs: ['t_gather_idx_out'],
    attributes: [{ name: 'axis', type: 'int', value: 1 }],
  });
  return addNode(state, {
    opType: 'GatherND',
    name: 't_pool_gather',
    inputs: [finalNorm, gatherIdx],
    outputs: ['t_pooled'],
  });
}

export function buildClipTextOnnx(weights: WeightLocationMap): Uint8Array {
  const state = createGraphState(weights);
  const { embedded, batchScalar, seqScalar } = addTextEmbeddings(state);
  const causalMask = addTextCausalMask(state, seqScalar);
  const encoded = addTransformerEncoder(state, embedded, {
    prefix: 'text_model',
    embedDim: CLIP_DIMS.textEmbed,
    heads: CLIP_DIMS.textHeads,
    layers: CLIP_DIMS.textLayers,
    causalMask,
  });
  const finalNorm = addLayerNorm(
    state,
    encoded,
    'text_model.final_layer_norm',
    't_final'
  );
  const pooled = addTextPooling(state, finalNorm, batchScalar);
  const projected = addLinear(state, {
    input: pooled,
    weight: 'text_projection.weight',
    bias: null,
    tag: 't_proj',
  });
  const out = addNode(state, {
    opType: 'Identity',
    name: 't_out_id',
    inputs: [projected],
    outputs: ['text_embeds'],
  });
  return encodeOnnxModel({
    name: 'uiclip_text',
    inputs: [
      {
        name: 'input_ids',
        elemType: ONNX_DTYPE_INT64,
        dims: ['batch', 'seq_len'],
      },
    ],
    outputs: [
      {
        name: out,
        elemType: ONNX_DTYPE_FLOAT,
        dims: ['batch', CLIP_DIMS.projection],
      },
    ],
    initializers: state.initializers,
    nodes: state.nodes,
  });
}

export function requiredVisionWeights(): readonly WeightSpec[] {
  const d = CLIP_DIMS;
  return [
    { name: 'vision_model.embeddings.class_embedding', shape: [d.visionEmbed] },
    {
      name: 'vision_model.embeddings.patch_embedding.weight',
      shape: [d.visionEmbed, 3, d.patchSize, d.patchSize],
    },
    {
      name: 'vision_model.embeddings.position_embedding.weight',
      shape: [d.visionSeqLen, d.visionEmbed],
    },
    { name: 'vision_model.pre_layrnorm.weight', shape: [d.visionEmbed] },
    { name: 'vision_model.pre_layrnorm.bias', shape: [d.visionEmbed] },
    { name: 'vision_model.post_layernorm.weight', shape: [d.visionEmbed] },
    { name: 'vision_model.post_layernorm.bias', shape: [d.visionEmbed] },
    { name: 'visual_projection.weight', shape: [d.projection, d.visionEmbed] },
    ...layerWeightSpecs(
      'vision_model',
      d.visionLayers,
      d.visionEmbed,
      d.visionMlp
    ),
  ];
}

export function requiredTextWeights(): readonly WeightSpec[] {
  const d = CLIP_DIMS;
  return [
    {
      name: 'text_model.embeddings.token_embedding.weight',
      shape: [d.vocabSize, d.textEmbed],
    },
    {
      name: 'text_model.embeddings.position_embedding.weight',
      shape: [d.maxPos, d.textEmbed],
    },
    { name: 'text_model.final_layer_norm.weight', shape: [d.textEmbed] },
    { name: 'text_model.final_layer_norm.bias', shape: [d.textEmbed] },
    { name: 'text_projection.weight', shape: [d.projection, d.textEmbed] },
    ...layerWeightSpecs('text_model', d.textLayers, d.textEmbed, d.textMlp),
  ];
}
