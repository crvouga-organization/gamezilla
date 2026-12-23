// @io-wall-ok filesystem network
import { resolve, sep } from 'node:path';
export function startStaticStorybook(storybookDir: string): {
  readonly baseUrl: string;
  readonly stop: () => void;
} {
  const root = resolve(storybookDir);
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const pathname = decodeURIComponent(new URL(request.url).pathname);
      const target = resolve(root, `.${pathname}`);
      if (target !== root && !target.startsWith(`${root}${sep}`)) {
        return new Response('Forbidden', { status: 403 });
      }
      const file = Bun.file(
        target === root ? resolve(root, 'index.html') : target
      );
      if (!(await file.exists()))
        return new Response('Not found', { status: 404 });
      const immutable =
        pathname.startsWith('/assets/') ||
        pathname.startsWith('/sb-common-assets/');
      return new Response(file, {
        headers: {
          'Cache-Control': immutable
            ? 'public, max-age=31536000, immutable'
            : 'no-cache',
        },
      });
    },
  });
  return {
    baseUrl: `http://127.0.0.1:${String(server.port)}`,
    stop: () => {
      void server.stop(true);
    },
  };
}
