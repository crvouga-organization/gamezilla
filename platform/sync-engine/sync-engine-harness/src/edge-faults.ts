import type { Topic } from '@platform/pubsub-shared/topic';
import {
  createCrashArms,
  createFaultRecorder,
  type FaultPhase,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import {
  CORRUPTION_VARIANTS,
  type CRASH_EVENTS,
  httpVariants,
} from './catalog';
import type { HarnessCorruptionVariant } from './corruption-faults';
import type { HarnessPubsubFault } from './edge-fault-pubsub';
import { createPubsubFaultArms } from './edge-fault-pubsub';
import type { VerdictCorruption } from './hostile-responses';
import type { LocalStorageTamper } from './storage-faults';

export type HarnessCrashEvent = (typeof CRASH_EVENTS)[number];
const CRASH_PHASE: Partial<Record<HarnessCrashEvent, FaultPhase>> = {
  beforeNextLocalWriteCommit: 'before-commit',
  afterNextLocalWriteCommit: 'after-commit',
  afterNextMutationsPostAccepted: 'before-ack',
};
type Route = 'mutations' | 'query';

function httpPhase(fault: HarnessHttpFault): FaultPhase | undefined {
  switch (fault.kind) {
    case 'dropMutationsResponse':
    case 'failMutationsAfterCommit':
      return 'before-ack';
    case 'abortResponseBody':
      return fault.route === 'mutations' ? 'before-ack' : undefined;
    default:
      return undefined;
  }
}

export type HarnessHttpFault =
  | {
      readonly kind: 'dropMutationsResponse';
    }
  | {
      readonly kind: 'dropQueryResponse';
    }
  | {
      readonly kind: 'failMutationsAfterCommit';
    }
  | {
      readonly kind: 'failMutationsInsideTxnAfter';
      readonly after: number;
    }
  | {
      readonly kind: 'invalidMutationsBody';
    }
  | {
      readonly kind: 'serverErrorOnNext';
      readonly route: 'mutations' | 'query';
    }
  | {
      readonly kind: 'corruptMutationsResponse';
      readonly variant: HarnessCorruptionVariant;
    }
  | {
      readonly kind: 'corruptQueryResponse';
      readonly variant: HarnessCorruptionVariant;
    }
  | {
      readonly kind: 'rateLimited';
      readonly route: 'mutations' | 'query';
      readonly retryAfterMs: number;
    }
  | {
      readonly kind: 'abortResponseBody';
      readonly route: 'mutations' | 'query';
    }
  | { readonly kind: 'batchTooLarge' }
  | {
      readonly kind: 'captivePortal';
      readonly route: 'mutations' | 'query';
    }
  | {
      readonly kind: 'forbidden';
      readonly route: 'mutations' | 'query';
    }
  | {
      readonly kind: 'dropRequest';
      readonly route: 'mutations' | 'query';
    }
  | {
      readonly kind: 'corruptVerdicts';
      readonly variant: VerdictCorruption;
    }
  | {
      readonly kind: 'authExpiredInFlight';
      readonly route: 'mutations' | 'query';
    };

export type EdgeFaultController = {
  readonly recorder: FaultRecorder;
  lastDamage?: { readonly device: string; readonly tamper: LocalStorageTamper };
  readonly watchFaults: () => ReturnType<FaultRecorder['watch']>;
  readonly cancelCrash: (nodeId: string, event: HarnessCrashEvent) => boolean;
  readonly armCrash: (nodeId: string, event: HarnessCrashEvent) => void;
  readonly clearCrashArms: (nodeId?: string) => void;
  readonly hasAnyArm: () => boolean;
  readonly takeCrash: (nodeId: string, event: HarnessCrashEvent) => boolean;
  readonly hasHttpFault: (nodeId: string) => boolean;
  readonly armHttpFault: (nodeId: string, fault: HarnessHttpFault) => void;
  readonly clearHttpFaults: (nodeId?: string) => void;
  readonly takeHttpFault: (
    nodeId: string,
    kind: HarnessHttpFault['kind'],
    route?: Route
  ) => HarnessHttpFault | undefined;
  readonly peekHttpFault: (
    nodeId: string,
    kind: HarnessHttpFault['kind'],
    route?: Route
  ) => HarnessHttpFault | undefined;
  readonly armPublishFault: (count: number | 'next') => void;
  readonly clearPublishFault: () => void;
  readonly takePublishFault: () => boolean;
  readonly armPubsubFault: (fault: HarnessPubsubFault) => void;
  readonly clearPubsubFaults: () => void;
  readonly takePubsubCorruption: (
    topic: Topic
  ) => HarnessCorruptionVariant | undefined;
  readonly shouldDropTopic: (topic: Topic) => boolean;
  readonly duplicatePublishCount: () => number;
};

type HttpFaultArms = Pick<
  EdgeFaultController,
  | 'hasHttpFault'
  | 'armHttpFault'
  | 'clearHttpFaults'
  | 'takeHttpFault'
  | 'peekHttpFault'
>;

function createHttpFaultArms(recorder: FaultRecorder): HttpFaultArms {
  const httpFaults = new Map<string, HarnessHttpFault[]>();
  function match(
    nodeId: string,
    kind: HarnessHttpFault['kind'],
    route?: Route
  ) {
    if (recorder.active() && kind !== 'failMutationsInsideTxnAfter')
      for (const fault of httpVariants(kind, route))
        recorder.visit('armHttpFault', [nodeId, fault], false, {
          phase: httpPhase(fault),
        });
    return (
      httpFaults
        .get(nodeId)
        ?.findIndex(
          (f) =>
            f.kind === kind &&
            (route === undefined || !('route' in f) || f.route === route)
        ) ?? -1
    );
  }
  return {
    hasHttpFault: (nodeId) => httpFaults.has(nodeId),
    armHttpFault(nodeId, fault) {
      const list = httpFaults.get(nodeId) ?? [];
      list.push(fault);
      httpFaults.set(nodeId, list);
    },
    clearHttpFaults(nodeId) {
      if (nodeId === undefined) {
        httpFaults.clear();
        return;
      }
      httpFaults.delete(nodeId);
    },
    takeHttpFault(nodeId, kind, route) {
      const idx = match(nodeId, kind, route);
      const list = httpFaults.get(nodeId);
      if (idx < 0 || list === undefined) return undefined;
      const [fault] = list.splice(idx, 1);
      if (list.length === 0) httpFaults.delete(nodeId);
      if (fault !== undefined)
        recorder.visit('armHttpFault', [nodeId, fault], true, {
          phase: httpPhase(fault),
        });
      return fault;
    },
    peekHttpFault(nodeId, kind, route) {
      const index = match(nodeId, kind, route);
      return httpFaults.get(nodeId)?.[index];
    },
  };
}

type PublishArms = Pick<
  EdgeFaultController,
  'armPublishFault' | 'clearPublishFault' | 'takePublishFault'
>;

function createPublishArms(recorder: FaultRecorder): PublishArms {
  let publishRemaining = 0;
  return {
    armPublishFault(count) {
      publishRemaining = count === 'next' ? 1 : Math.max(0, count);
    },
    clearPublishFault() {
      publishRemaining = 0;
    },
    takePublishFault() {
      recorder.visit('publishFault', ['next'], publishRemaining > 0);
      if (publishRemaining <= 0) return false;
      publishRemaining -= 1;
      return true;
    },
  };
}

export function createBoundaryFaultController(): EdgeFaultController {
  const pubsub = createPubsubFaultArms();
  const recorder = createFaultRecorder();
  return {
    recorder,
    watchFaults: () =>
      recorder.watch(
        'armCrashAt',
        'armHttpFault',
        'armStoragePressure',
        'failNextOpen',
        'protocolCut',
        'armPubsubFault',
        'publishFault'
      ),
    ...createCrashArms<HarnessCrashEvent>((id, event, fired) =>
      recorder.visit('armCrashAt', [id, event], fired, {
        phase: CRASH_PHASE[event],
      })
    ),
    ...createHttpFaultArms(recorder),
    ...createPublishArms(recorder),
    armPubsubFault(fault) {
      pubsub.arm(fault);
    },
    clearPubsubFaults() {
      pubsub.clear();
    },
    takePubsubCorruption(topic) {
      const chosen = pubsub.takeCorruption(topic);
      for (const variant of CORRUPTION_VARIANTS)
        recorder.visit(
          'armPubsubFault',
          [{ kind: 'corruptPubsubPayload', variant }],
          chosen === variant
        );
      return chosen;
    },
    shouldDropTopic(topic) {
      const dropped = pubsub.shouldDropTopic(topic);
      recorder.visit(
        'armPubsubFault',
        [{ kind: 'dropTopic', topic, count: 1 }],
        dropped
      );
      return dropped;
    },
    duplicatePublishCount() {
      const count = pubsub.duplicatePublishCount();
      recorder.visit(
        'armPubsubFault',
        [{ kind: 'duplicatePublish', count: 1 }],
        count > 0
      );
      return count;
    },
  };
}
