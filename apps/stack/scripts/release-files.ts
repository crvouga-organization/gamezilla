export type ReleaseFile = {
  readonly name: string;
  readonly bytes: Uint8Array;
};

export function textFile(name: string, text: string): ReleaseFile {
  return { name, bytes: new TextEncoder().encode(text) };
}
