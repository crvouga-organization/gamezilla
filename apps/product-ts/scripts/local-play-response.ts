// @io-wall-ok network timers
export function checkContentType(
  path: string,
  value: string | null,
  status = 200
): void {
  const type = value?.split(';')[0]?.trim().toLowerCase();
  const allowed =
    status === 404
      ? ['text/html']
      : path.endsWith('.js')
        ? ['application/javascript', 'text/javascript']
        : path.endsWith('.png')
          ? ['image/png']
          : path.endsWith('.txt')
            ? ['text/plain']
            : ['text/html'];
  if (!type || !allowed.includes(type))
    throw new Error(path + ' unexpected content type ' + value);
}

export async function checkResponse(
  options: Omit<Parameters<typeof checkVariant>[0], 'query'>
) {
  for (const query of ['', '?utm_source=instagram'])
    await checkVariant({ ...options, query });
}

async function checkVariant({
  origin,
  status,
  path,
  method,
  accept,
  query,
  required,
  expected,
}: {
  origin: string;
  status: number;
  path: string;
  method: string;
  accept: string;
  query: string;
  required: readonly { name: string; value: string }[];
  expected: Buffer;
}) {
  const url = new URL(path + query, origin);
  const result = await fetch(url, {
    method,
    headers: { accept },
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
  });
  const label = method + ' ' + path + query + ' ' + accept;
  if (result.status !== status)
    throw new Error(label + ' returned ' + result.status);
  checkContentType(path, result.headers.get('content-type'), status);
  if (result.headers.has('set-cookie'))
    throw new Error(label + ' set a cookie');
  for (const header of required) {
    if (result.headers.get(header.name) !== header.value)
      throw new Error(label + ' unexpected ' + header.name);
  }
  const body = await result.bytes();
  if (method === 'HEAD' ? body.length !== 0 : !expected.equals(body))
    throw new Error(label + ' mismatched release content');
}
