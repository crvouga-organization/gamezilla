// @io-wall-ok network timers
export async function checkResponse({
  origin,
  status,
  path,
  method,
  accept,
  required,
  expected,
}: {
  origin: string;
  status: number;
  path: string;
  method: string;
  accept: string;
  required: readonly { name: string; value: string }[];
  expected: Buffer;
}) {
  const url = new URL(path + '?utm_source=instagram', origin);
  const result = await fetch(url, {
    method,
    headers: { accept },
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
  });
  const label = method + ' ' + path + ' ' + accept;
  if (result.status !== status)
    throw new Error(label + ' returned ' + result.status);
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
