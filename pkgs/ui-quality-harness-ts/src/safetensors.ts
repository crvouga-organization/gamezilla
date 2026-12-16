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
