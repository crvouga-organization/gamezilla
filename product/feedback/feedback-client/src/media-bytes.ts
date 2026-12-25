// Blob snapshots exactly the view, even when the backing buffer contains other files.
export function toBlobPart(bytes: Uint8Array): BlobPart {
  return bytes.buffer instanceof ArrayBuffer
    ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    : new Uint8Array(bytes);
}

// Bound temporary stream buffers for 25 MiB files and preserve selection order.
export async function readMediaBatch<T, U>(
  entries: readonly T[],
  read: (entry: T, index: number) => Promise<U | null>
): Promise<U[]> {
  const files: U[] = [];
  const width = 2;
  for (let start = 0; start < entries.length; start += width) {
    const batch = await Promise.all(
      entries
        .slice(start, start + width)
        .map((entry, offset) => read(entry, start + offset))
    );
    for (const file of batch) if (file !== null) files.push(file);
  }
  return files;
}
