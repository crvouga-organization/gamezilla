import { type ActorDefinition, openActor } from '@platform/actor-shared/actor';
import { zstdDecoded } from '@product/puzzle-import-shared/catalogue-zstd-stream';
import { readCatalogueFile } from './catalogue-file-reading';

type Request = { readonly file: Blob; readonly name: string } | null;
type Reply = Uint8Array | null;

export const catalogueDecode: ActorDefinition<Request, Reply> = {
  name: 'catalogue-decode',
  input: (value): value is Request =>
    value === null ||
    (typeof value === 'object' &&
      'file' in value &&
      value.file instanceof Blob &&
      'name' in value &&
      typeof value.name === 'string'),
  output: (value): value is Reply =>
    value === null ||
    (value instanceof Uint8Array &&
      value.length > 0 &&
      value.length <= 128 * 1024),
  create() {
    let blocks: ReturnType<typeof zstdDecoded> | undefined;
    return async (request, { signal }) => {
      if (request) {
        if (blocks) throw new Error('Catalogue already open');
        blocks = zstdDecoded(readCatalogueFile(request.file, request.name));
      }
      if (!blocks) throw new Error('Catalogue not open');
      const next = await blocks.next();
      signal.throwIfAborted();
      return next.done ? null : next.value;
    };
  },
};

export function decodedCatalogue(file: File, name: string) {
  const actor = openActor(catalogueDecode, { capacity: 1 });
  let request: Request = { file, name };
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          const chunk = await actor.ask(request);
          request = null;
          if (chunk !== null) controller.enqueue(chunk);
          else {
            actor.stop();
            controller.close();
          }
        } catch (error) {
          actor.stop();
          controller.error(error);
        }
      },
      cancel: actor.stop,
    },
    { highWaterMark: 0 }
  );
}
