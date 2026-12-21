import { assert } from '@pkgs/assert-root-shared-ts/singleton';

const encoder = new TextEncoder();
const MAX_ONNX_BUFFER_BYTES = 512 * 1024 * 1024;

export const ONNX_DTYPE_FLOAT = 1;
export const ONNX_DTYPE_INT64 = 7;

export type ExternalTensorRef = {
  readonly location: string;
  readonly offset: number;
  readonly length: number;
};

export type OnnxAttribute =
  | { readonly name: string; readonly type: 'float'; readonly value: number }
  | { readonly name: string; readonly type: 'int'; readonly value: number }
  | {
      readonly name: string;
      readonly type: 'ints';
      readonly values: readonly number[];
    };

export type OnnxNode = {
  readonly opType: string;
  readonly name: string;
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
  readonly attributes?: readonly OnnxAttribute[];
};

export type OnnxInitializer = {
  readonly name: string;
  readonly dims: readonly number[];
  readonly dataType: number;
  readonly rawData?: Uint8Array;
  readonly external?: ExternalTensorRef;
};

export type OnnxDim = number | string;

export type OnnxValueInfo = {
  readonly name: string;
  readonly elemType: number;
  readonly dims: readonly OnnxDim[];
};

export type OnnxGraphSpec = {
  readonly name: string;
  readonly inputs: readonly OnnxValueInfo[];
  readonly outputs: readonly OnnxValueInfo[];
  readonly initializers: readonly OnnxInitializer[];
  readonly nodes: readonly OnnxNode[];
};

function varintBytes(value: number | bigint): Uint8Array {
  let remaining = BigInt.asUintN(64, BigInt(value));
  const out: number[] = [];
  for (let step = 0; step < 10; step++) {
    const low = Number(remaining & 0x7fn);
    remaining >>= 7n;
    if (remaining === 0n) {
      out.push(low);
      return Uint8Array.from(out);
    }
    out.push(low | 0x80);
  }
  throw new RangeError('Protobuf varint exceeded 10 bytes');
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  assert.inRange(
    total,
    0,
    MAX_ONNX_BUFFER_BYTES,
    'onnx protobuf payload exceeds maximum byte size'
  );
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function fieldVarint(fieldNumber: number, value: number | bigint): Uint8Array {
  return concatBytes([varintBytes((fieldNumber << 3) | 0), varintBytes(value)]);
}

function fieldBytes(fieldNumber: number, payload: Uint8Array): Uint8Array {
  return concatBytes([
    varintBytes((fieldNumber << 3) | 2),
    varintBytes(payload.byteLength),
    payload,
  ]);
}

function fieldString(fieldNumber: number, value: string): Uint8Array {
  return fieldBytes(fieldNumber, encoder.encode(value));
}

function fieldFloat(fieldNumber: number, value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setFloat32(0, value, true);
  return concatBytes([varintBytes((fieldNumber << 3) | 5), bytes]);
}

function encodeStringEntry(key: string, value: string): Uint8Array {
  return concatBytes([fieldString(1, key), fieldString(2, value)]);
}

function encodeAttribute(attr: OnnxAttribute): Uint8Array {
  if (attr.type === 'float') {
    return concatBytes([
      fieldString(1, attr.name),
      fieldFloat(2, attr.value),
      fieldVarint(20, 1),
    ]);
  }
  if (attr.type === 'int') {
    return concatBytes([
      fieldString(1, attr.name),
      fieldVarint(3, attr.value),
      fieldVarint(20, 2),
    ]);
  }
  return concatBytes([
    fieldString(1, attr.name),
    ...attr.values.map((item) => fieldVarint(8, item)),
    fieldVarint(20, 7),
  ]);
}

function encodeNode(node: OnnxNode): Uint8Array {
  return concatBytes([
    ...node.inputs.map((input) => fieldString(1, input)),
    ...node.outputs.map((output) => fieldString(2, output)),
    fieldString(3, node.name),
    fieldString(4, node.opType),
    ...(node.attributes ?? []).map((attr) =>
      fieldBytes(5, encodeAttribute(attr))
    ),
  ]);
}

function encodeInitializer(tensor: OnnxInitializer): Uint8Array {
  const parts: Uint8Array[] = [
    ...tensor.dims.map((dim) => fieldVarint(1, dim)),
    fieldVarint(2, tensor.dataType),
    fieldString(8, tensor.name),
  ];
  if (tensor.external) {
    parts.push(
      fieldBytes(13, encodeStringEntry('location', tensor.external.location)),
      fieldBytes(
        13,
        encodeStringEntry('offset', String(tensor.external.offset))
      ),
      fieldBytes(
        13,
        encodeStringEntry('length', String(tensor.external.length))
      ),
      fieldVarint(14, 1)
    );
  } else if (tensor.rawData) {
    parts.push(fieldBytes(9, tensor.rawData));
  }
  return concatBytes(parts);
}

function encodeDim(dim: OnnxDim): Uint8Array {
  return typeof dim === 'number' ? fieldVarint(1, dim) : fieldString(2, dim);
}

function encodeValueInfo(info: OnnxValueInfo): Uint8Array {
  const shape = concatBytes(
    info.dims.map((dim) => fieldBytes(1, encodeDim(dim)))
  );
  const tensorType = concatBytes([
    fieldVarint(1, info.elemType),
    fieldBytes(2, shape),
  ]);
  return concatBytes([
    fieldString(1, info.name),
    fieldBytes(2, fieldBytes(1, tensorType)),
  ]);
}

function encodeGraph(graph: OnnxGraphSpec): Uint8Array {
  return concatBytes([
    ...graph.nodes.map((node) => fieldBytes(1, encodeNode(node))),
    fieldString(2, graph.name),
    ...graph.initializers.map((tensor) =>
      fieldBytes(5, encodeInitializer(tensor))
    ),
    ...graph.inputs.map((input) => fieldBytes(11, encodeValueInfo(input))),
    ...graph.outputs.map((output) => fieldBytes(12, encodeValueInfo(output))),
  ]);
}

export function encodeOnnxModel(
  graph: OnnxGraphSpec,
  opsetVersion = 17
): Uint8Array {
  const opset = concatBytes([fieldString(1, ''), fieldVarint(2, opsetVersion)]);
  return concatBytes([
    fieldVarint(1, 9),
    fieldString(2, 'ui-quality-clip-onnx'),
    fieldBytes(7, encodeGraph(graph)),
    fieldBytes(8, opset),
  ]);
}

export function float32Bytes(values: readonly number[]): Uint8Array {
  const array = Float32Array.from(values);
  return new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
}

export function int64Bytes(values: readonly (number | bigint)[]): Uint8Array {
  const array = BigInt64Array.from(values.map((value) => BigInt(value)));
  return new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
}

export type SafetensorMeta = {
  readonly dtype: string;
  readonly shape: readonly number[];
  readonly start: number;
  readonly end: number;
};

export type SafetensorsHeader = {
  readonly dataStart: number;
  readonly tensors: ReadonlyMap<string, SafetensorMeta>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNumberArray(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.every((entry) => typeof entry === 'number' && Number.isFinite(entry))
  );
}

function parseEntry(name: string, value: unknown): SafetensorMeta {
  if (!isRecord(value))
    throw new TypeError(`Safetensors entry ${name} is not an object`);
  const { dtype, shape, data_offsets: offsets } = value;
  if (typeof dtype !== 'string' || !isNumberArray(shape))
    throw new TypeError(`Safetensors entry ${name} has invalid dtype or shape`);
  if (!isNumberArray(offsets) || offsets.length !== 2)
    throw new TypeError(`Safetensors entry ${name} has invalid data_offsets`);
  const start = offsets[0];
  const end = offsets[1];
  if (start === undefined || end === undefined || end < start)
    throw new TypeError(`Safetensors entry ${name} has inverted offsets`);
  return { dtype, shape, start, end };
}

export function parseSafetensorsHeader(prefix: Uint8Array): SafetensorsHeader {
  if (prefix.byteLength < 8)
    throw new RangeError('Safetensors buffer shorter than 8-byte header');
  const view = new DataView(
    prefix.buffer,
    prefix.byteOffset,
    prefix.byteLength
  );
  const headerLength = Number(view.getBigUint64(0, true));
  const dataStart = 8 + headerLength;
  if (headerLength <= 0 || dataStart > prefix.byteLength)
    throw new RangeError(
      `Safetensors header length ${String(headerLength)} exceeds prefix size`
    );
  const raw: unknown = JSON.parse(
    new TextDecoder().decode(prefix.subarray(8, dataStart))
  );
  if (!isRecord(raw)) throw new TypeError('Safetensors header is not object');
  const tensors = new Map<string, SafetensorMeta>();
  for (const [name, value] of Object.entries(raw)) {
    if (name === '__metadata__') continue;
    tensors.set(name, parseEntry(name, value));
  }
  return { dataStart, tensors };
}

export function requireFloat32Tensor(
  header: SafetensorsHeader,
  name: string,
  expectedShape: readonly number[]
): SafetensorMeta {
  const meta = header.tensors.get(name);
  if (!meta) throw new Error(`Missing tensor ${name} in safetensors`);
  if (meta.dtype !== 'F32')
    throw new Error(`Expected F32 for ${name}, got ${meta.dtype}`);
  const matches =
    meta.shape.length === expectedShape.length &&
    meta.shape.every((dim, index) => dim === expectedShape[index]);
  if (!matches) {
    throw new Error(
      `Expected shape [${expectedShape.join(',')}] for ${name}, got [${meta.shape.join(',')}]`
    );
  }
  return meta;
}
