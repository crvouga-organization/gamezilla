import {
  recordSyncTransport,
  type SyncTransportCause,
} from '@platform/observability-shared/metric-contract';
import type {
  PubSubMux,
  PubSubMuxFallbackReason,
} from '@platform/pubsub-shared/interface';

function httpCauseOf(mux: PubSubMux | null | undefined): SyncTransportCause {
  const reason = mux?.unavailableReason?.();
  if (reason === undefined) return 'http_no_pubsub';
  return `http_${reason}`;
}

function fallbackCauseOf(reason: PubSubMuxFallbackReason): SyncTransportCause {
  if (reason === 'rebind') return 'fallback_rebind';
  if (reason === 'closed') return 'fallback_closed';
  if (reason === 'too_large') return 'fallback_too_large';
  return 'fallback_busy';
}

export function postSyncFirst(args: {
  readonly mux: PubSubMux | null | undefined;
  readonly request: {
    readonly method: 'GET' | 'POST' | 'PUT';
    readonly path: string;
    readonly body?: string | Uint8Array | undefined;
    readonly signal?: AbortSignal | null | undefined;
  };
  readonly paths: { readonly query: string; readonly mutations: string };
  readonly bearer: string | null;
  readonly stage: 'read' | 'write' | undefined;
  readonly postHttp: () => Promise<Response>;
}): Promise<Response> {
  const { mux, request, paths, bearer, stage, postHttp } = args;
  const http = (outcome: 'http' | 'fallback', cause: SyncTransportCause) => {
    if (stage !== undefined) recordSyncTransport(stage, outcome, cause);
    return postHttp();
  };
  const detailed = mux?.syncHttpDetailed;
  const simple = mux?.syncHttp;
  if (!mux?.isEnabled() || (detailed === undefined && simple === undefined)) {
    return http('http', httpCauseOf(mux));
  }
  const { signal, ...rest } = request;
  signal?.throwIfAborted();
  const payload = {
    ...rest,
    queryPath: paths.query,
    mutationsPath: paths.mutations,
    bearer,
  };
  if (detailed !== undefined) {
    return detailed.call(mux, payload).then((result) => {
      if (result.kind === 'fallback')
        return http('fallback', fallbackCauseOf(result.reason));
      const outcome = result.response.ok ? 'socket_ok' : 'socket_error';
      if (stage !== undefined) recordSyncTransport(stage, outcome, outcome);
      return result.response;
    });
  }
  if (simple === undefined) return http('http', httpCauseOf(mux));
  return simple.call(mux, payload).then((response) => {
    if (response === null) return http('fallback', 'fallback_busy');
    const outcome = response.ok ? 'socket_ok' : 'socket_error';
    if (stage !== undefined) recordSyncTransport(stage, outcome, outcome);
    return response;
  });
}
