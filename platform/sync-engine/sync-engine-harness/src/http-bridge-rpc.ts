import type { EndpointId } from '@platform/test-runtime-shared/network-state';
import type { Scheduler as VirtualScheduler } from '@platform/test-runtime-shared/scheduler';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import type {
  HarnessHttpRequestBody,
  HarnessHttpResponse,
} from './http-bridge-types';
import type { SyncNetwork } from './network';

export type HarnessHttpPending = Map<
  string,
  {
    readonly resolve: (v: HarnessHttpResponse) => void;
    readonly reject: (e: unknown) => void;
  }
>;

export type CreateHarnessHttpRpcArgs = {
  readonly network: SyncNetwork;
  readonly clientId: EndpointId;
  readonly serverId: EndpointId;
  readonly scheduler: VirtualScheduler;
  readonly timeoutMs: number;
  readonly pending: HarnessHttpPending;
};

export function createHarnessHttpRpc(
  args: CreateHarnessHttpRpcArgs
): (req: HarnessHttpRequestBody) => Promise<HarnessHttpResponse> {
  return async (req) => {
    const correlationId = req.correlationId;
    const response = new Promise<HarnessHttpResponse>((resolve, reject) => {
      args.pending.set(correlationId, { resolve, reject });
      args.scheduler.scheduleAfter(args.timeoutMs, () => {
        if (!args.pending.has(correlationId)) return;
        args.pending.delete(correlationId);
        reject(
          new HttpNetworkError(
            `harness http rpc timeout correlationId=${correlationId}`
          )
        );
      });
    });
    args.network.send(args.clientId, args.serverId, {
      ...req,
      replyTo: args.clientId,
    });
    return response;
  };
}

export function abortAllPending(
  pending: HarnessHttpPending,
  message: string
): void {
  for (const [, w] of pending) {
    w.reject(new HttpNetworkError(message));
  }
  pending.clear();
}
