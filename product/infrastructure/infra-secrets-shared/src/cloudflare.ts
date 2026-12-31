export const HEX32_RE = /^[0-9a-f]{32}$/;

export function cfHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}
