import type { Timers } from '@platform/clock-shared/types';
import {
  dependsOnGoodbye,
  mayAskNextOwner,
} from '@platform/sql-client-sqlite-web-shared/next-owner';
import type {
  PendingRpc,
  RpcRequest,
  RpcResponse,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import {
  awaitRpcResponse,
  LAST_LETTERS_MS,
  leaderLostError,
  serializeError,
  settleRpcResponse,
  untouched,
} from '@platform/sql-client-sqlite-web-shared/rpc';

type Letter = { readonly request: RpcRequest; sentTo: string | null };

type Owner = {
  readonly name: string;
  readonly deliver: (request: RpcRequest) => void;
};

type Missing = { readonly name: string; readonly timer: unknown };

export type OwnerMail = {
  readonly ask: (request: RpcRequest) => Promise<unknown>;
  readonly hear: (response: RpcResponse) => boolean;
  readonly hasOwner: () => boolean;
  readonly ownerIs: (owner: Owner) => void;
  readonly ownerLeft: (name: string, unsettled: readonly string[]) => void;
  readonly ownerGone: () => void;
  readonly giveUp: (reason: unknown) => void;
};

type Untouched = (id: string) => boolean;

const NOTHING_IS_KNOWN: Untouched = () => false;

function createPost(timers: Timers) {
  const pending = new Map<string, PendingRpc>();
  const letters = new Map<string, Letter>();
  const sentTo = (name: string): readonly Letter[] =>
    [...letters.values()].filter((letter) => letter.sentTo === name);
  const refuse = ({ request }: Letter, reason: unknown): void => {
    const error = serializeError(reason);
    settleRpcResponse(pending, { id: request.id, ok: false, error }, timers);
  };
  const keepOrRefuse = (letter: Letter, wasUntouched: boolean): void => {
    const lost = leaderLostError('Database owner disconnected');
    if (mayAskNextOwner(letter.request.op, wasUntouched)) letter.sentTo = null;
    else refuse(letter, wasUntouched ? untouched(lost) : lost);
  };
  return {
    ask: async (request: RpcRequest, send: () => void): Promise<unknown> => {
      const { id, op } = request;
      letters.set(id, { request, sentTo: null });
      try {
        return await awaitRpcResponse({ id, op, pending, timers, send });
      } finally {
        letters.delete(id);
      }
    },
    hear: (response: RpcResponse): boolean => {
      const { id, from } = response;
      if (from !== undefined && letters.get(id)?.sentTo !== from) return false;
      return settleRpcResponse(pending, response, timers);
    },
    deliverTo: ({ name, deliver }: Owner): void => {
      for (const letter of letters.values()) {
        if (letter.sentTo !== null || !pending.has(letter.request.id)) continue;
        letter.sentTo = name;
        deliver(letter.request);
      }
    },
    needsGoodbyeOf: (name: string): boolean =>
      sentTo(name).some(({ request }) => dependsOnGoodbye(request.op)),
    takeBackFrom: (name: string, isUntouched: Untouched): void => {
      for (const letter of sentTo(name))
        keepOrRefuse(letter, isUntouched(letter.request.id));
    },
    giveUp: (reason: unknown): void => {
      for (const letter of letters.values()) {
        if (letter.sentTo !== null) keepOrRefuse(letter, false);
        refuse(letter, reason);
      }
    },
  };
}

export function createOwnerMail(timers: Timers): OwnerMail {
  const post = createPost(timers);
  const known: { owner: Owner | null; missing: Missing | null } = {
    owner: null,
    missing: null,
  };
  const deliver = (): void => {
    const { owner, missing } = known;
    if (owner !== null && missing === null) post.deliverTo(owner);
  };
  const stopWaiting = (): void => {
    if (known.missing !== null) timers.clearTimeout(known.missing.timer);
    known.missing = null;
  };
  const decide = (name: string, isUntouched: Untouched): void => {
    if (known.missing?.name === name) stopWaiting();
    post.takeBackFrom(name, isUntouched);
    deliver();
  };
  const ownerGone = (): void => {
    const name = known.owner?.name;
    known.owner = null;
    if (name === undefined) return;
    if (!post.needsGoodbyeOf(name)) {
      decide(name, NOTHING_IS_KNOWN);
      return;
    }
    const timer = timers.setTimeout(
      () => decide(name, NOTHING_IS_KNOWN),
      LAST_LETTERS_MS
    );
    known.missing = { name, timer };
  };
  return {
    ask: (request) => post.ask(request, deliver),
    hear: post.hear,
    hasOwner: () => known.owner !== null,
    ownerIs: (owner) => {
      if (known.owner?.name === owner.name) return;
      ownerGone();
      known.owner = owner;
      deliver();
    },
    ownerLeft: (name, unsettled) => {
      if (known.owner?.name === name) known.owner = null;
      decide(name, (id) => !unsettled.includes(id));
    },
    ownerGone,
    giveUp: (reason) => {
      known.owner = null;
      stopWaiting();
      post.giveUp(reason);
    },
  };
}
