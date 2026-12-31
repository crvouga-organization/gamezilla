import { useHttpClient } from '@platform/http-context-client/solid';
import { useConfigService } from '@product/auth-client/config-service-context';

export function useLichessDownload() {
  const http = useHttpClient();
  const api = useConfigService().getApiUrl();
  return (user: string, signal: AbortSignal) => {
    const url = new URL('/api/lichess-export', api);
    url.searchParams.set('user', user);
    return http.fetch(url, { method: 'POST', credentials: 'omit', signal });
  };
}
