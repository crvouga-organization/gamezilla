import { createSteadyEffect } from '@platform/clock-client/steady';
import type { SpaceCloseRisk } from '@product/spaces-shared/space-close-policy';
import { untrack } from 'solid-js';
import { useLeaveSpace } from './use-leave-space';
import { useReadSpaceCloseRisk } from './use-space-close-risk';
import { useStopSpace } from './use-stop-space';

export type SpaceCloseRequest = {
  readonly spaceId: string;
  readonly confirm: boolean;
  readonly risk?: SpaceCloseRisk | undefined;
  readonly onSuccess?: (() => void) | undefined;
};

export type SpaceCloseRunnerProps = {
  readonly request: SpaceCloseRequest;
  readonly onDone: () => void;
  readonly onConfirm: (request: SpaceCloseRequest) => void;
};

function runSpaceClose(
  props: SpaceCloseRunnerProps,
  isHost: boolean,
  close: (spaceId: string) => Promise<unknown>
): void {
  const readRisk = useReadSpaceCloseRisk();
  createSteadyEffect(
    () => props.request,
    (request) => {
      const risk = untrack(() => readRisk(request.spaceId, { isHost }));
      if (!risk.safe || request.confirm) {
        props.onConfirm({ ...request, risk });
        return;
      }
      void close(request.spaceId).then(
        () => {
          request.onSuccess?.();
          props.onDone();
        },
        () => {
          props.onConfirm({ ...request, risk: undefined });
        }
      );
    }
  );
}

export function LeaveSpaceRequestRunner(props: SpaceCloseRunnerProps): null {
  runSpaceClose(props, false, useLeaveSpace());
  return null;
}

export function StopSpaceRequestRunner(props: SpaceCloseRunnerProps): null {
  runSpaceClose(props, true, useStopSpace());
  return null;
}
