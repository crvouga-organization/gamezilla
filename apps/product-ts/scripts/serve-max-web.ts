// @io-wall-ok environment

process.env['VITE_API_URL'] =
  process.env['VITE_API_URL'] ?? 'http://127.0.0.1:8787';
process.env['STATIC_WEB_PORT'] = process.env['STATIC_WEB_PORT'] ?? '5173';

await import('@apps/product-client-ts/static-web-server');

export {};
