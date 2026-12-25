import type {
  MutationUploadResult,
  MutationUploadRow,
} from '@platform/sync-engine-client/mutation-upload-queue';
import type { QueryRequest } from '@platform/sync-engine-client/subscription-runtime';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import type { EndpointId } from '@platform/test-runtime-shared/network-state';

export type HarnessHttpRequestBody =
  | {
      readonly kind: 'query';
      readonly correlationId: string;
      readonly requests: readonly QueryRequest[];
    }
  | {
      readonly kind: 'mutations';
      readonly correlationId: string;
      readonly mutations: readonly MutationUploadRow[];
    };

export type HarnessHttpRequest = HarnessHttpRequestBody & {
  readonly replyTo: EndpointId;
};

export type HarnessHttpResponse =
  | {
      readonly kind: 'query';
      readonly correlationId: string;
      readonly ok: true;
      readonly body: readonly QueryResponse[];
    }
  | {
      readonly kind: 'mutations';
      readonly correlationId: string;
      readonly ok: true;
      readonly body: MutationUploadResult;
    }
  | {
      readonly kind: 'error';
      readonly correlationId: string;
      readonly ok: false;
      readonly message: string;
      readonly retryAfterMs?: number;
    };

export type HarnessHandleMutationsOpts = {
  readonly failInsideTxnAfter?: number;
  readonly onArmed?: () => void;
};

export type HarnessHttpServerHandlers = {
  readonly handleQuery: (
    requests: readonly QueryRequest[],
    clientNode?: string
  ) => Promise<readonly QueryResponse[]>;
  readonly handleMutations: (
    mutations: readonly MutationUploadRow[],
    opts?: HarnessHandleMutationsOpts
  ) => Promise<MutationUploadResult>;
};
