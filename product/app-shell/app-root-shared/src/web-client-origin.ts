export function resolveWebClientOrigin(apiBaseURL: string): string {
  const trimmed = apiBaseURL.trim().replace(/\/$/, '');
  const api = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
  if (api.hostname === 'localhost' || api.hostname === '127.0.0.1') {
    return 'http://localhost:5173';
  }
  if (api.hostname.startsWith('api.')) {
    return `${api.protocol}//www.${api.hostname.slice('api.'.length)}`;
  }
  return `${api.protocol}//www.${api.hostname}`;
}
