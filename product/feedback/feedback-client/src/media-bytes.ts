export function toBlobPart(bytes: Uint8Array): BlobPart {
  return bytes.buffer instanceof ArrayBuffer
    ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    : new Uint8Array(bytes);
}

export async function readMediaBatch<T, U>(
  entries: readonly T[],
  read: (entry: T, index: number) => Promise<U | null>
): Promise<U[]> {
  const files: U[] = [];
  const width = 2;
  const count = Math.ceil(entries.length / width);
  for (let i = 0; i < count; i++) {
    const start = i * width;
    const batch = await Promise.all(
      entries
        .slice(start, start + width)
        .map((entry, offset) => read(entry, start + offset))
    );
    for (const file of batch) if (file !== null) files.push(file);
  }
  return files;
}
