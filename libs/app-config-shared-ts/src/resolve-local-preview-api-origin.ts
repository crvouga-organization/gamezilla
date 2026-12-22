// @io-wall-ok environment

import { DEFAULT_LOCAL_PREVIEW_API_ORIGIN } from './local-preview-api-origin';

const SECRET_NAME = 'LOCAL_PREVIEW_API_ORIGIN';

function trimStringOrNull(v: string | undefined): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t.length > 0 ? t : null;
}

export function resolveLocalPreviewApiOriginSync(): string {
  const fromEnv = trimStringOrNull(process.env['LOCAL_PREVIEW_API_ORIGIN']);
  if (fromEnv !== null) return fromEnv;
  const fromInjected = trimStringOrNull(process.env[SECRET_NAME]);
  if (fromInjected !== null) return fromInjected;
  return DEFAULT_LOCAL_PREVIEW_API_ORIGIN;
}
