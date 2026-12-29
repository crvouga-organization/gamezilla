import type { Plugin } from 'vite';

export function uncompressedPreview(): Plugin {
  return {
    name: 'uncompressed-preview',
    configurePreviewServer(server) {
      server.middlewares.use((request, _response, next) => {
        delete request.headers['accept-encoding'];
        next();
      });
    },
  };
}
