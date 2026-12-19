export function mobileSeller(unit: string | undefined) {
  const match = /^ca-app-(pub-\d{16})\/\d{10}$/.exec(unit ?? '');
  return match && match[1] !== 'pub-3940256099942544'
    ? googleSeller(match[1] ?? '')
    : null;
}
export function googleSeller(id: string) {
  return 'google.com, ' + id + ', DIRECT, f08c47fec0942fa0';
}
export function webSeller(client: string | undefined) {
  return client && /^ca-pub-\d{16}$/.test(client)
    ? googleSeller(client.slice(3))
    : null;
}
