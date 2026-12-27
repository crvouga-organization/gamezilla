import { assert } from '@platform/assert-shared/singleton';
import type { Serve } from '@platform/sql-client-harness/server-trouble';
import { createRequestTrouble } from '@platform/sql-client-harness/server-trouble';
import type { Turnstile } from '@platform/sql-client-harness/turnstile';
import type { FaultRecorder } from '@platform/test-runtime-shared/fault-sites';
import type { Act } from './sign-in-record';
import { NO_ACT } from './sign-in-record';

export type RequestTrouble = {
  readonly kind: 'never-arrives' | 'answer-is-lost';
  readonly at: number;
};

export type LinkTrouble = {
  readonly over: (serve: Serve) => Serve;
  readonly expect: (trouble: RequestTrouble) => void;
  readonly calm: () => void;
  readonly isExpected: () => boolean;
  readonly isBusy: () => boolean;
};

export function createLinkTrouble(args: {
  readonly turnstile: Turnstile;
  readonly faults: FaultRecorder;
  readonly device: string;
  readonly struck: () => void;
}): LinkTrouble {
  const { send, ...requests } = createRequestTrouble({
    ...args,
    action: 'requestTrouble',
  });
  let underWay = 0;
  return {
    ...requests,
    expect: (trouble) => {
      assert.positiveInteger(trouble.at, 'requests are counted from one');
      requests.expect(trouble);
    },
    over: (serve) => async (url, init) => {
      underWay += 1;
      try {
        await args.turnstile.pause();
        return await send(() => serve(url, init));
      } finally {
        underWay -= 1;
      }
    },
    isBusy: () => underWay > 0,
  };
}

export type Notice = {
  readonly url: string;
  readonly init: RequestInit | undefined;
  readonly about: Act;
};

export type NoticeBox = {
  readonly over: (serve: Serve) => Serve;
  readonly concerning: (about: Act) => void;
  readonly sent: readonly Notice[];
  readonly deliveries: () => number;
  readonly handled: ReadonlySet<Notice>;
  readonly waiting: Notice[];
  readonly hold: (held: boolean) => void;
  readonly holds: () => boolean;
  readonly deliver: (notice: Notice) => Promise<void>;
};

const NOTICE_PATH = '/auth/apple/notifications';

export function createNoticeBox(): NoticeBox {
  const sent: Notice[] = [];
  let deliveries = 0;
  const handled = new Set<Notice>();
  const waiting: Notice[] = [];
  const state: { held: boolean; about: Act; server: Serve | null } = {
    held: false,
    about: NO_ACT,
    server: null,
  };
  const deliver = async (notice: Notice): Promise<void> => {
    const { server } = state;
    if (server === null) throw new Error('the server never started');
    if (!sent.includes(notice)) sent.push(notice);
    try {
      deliveries++;
      const answer = await server(notice.url, notice.init);
      if (answer.ok) handled.add(notice);
      else waiting.push(notice);
    } catch {
      waiting.push(notice);
    }
  };
  return {
    over: (serve) => {
      state.server = serve;
      return async (url, init) => {
        if (!url.endsWith(NOTICE_PATH)) return await serve(url, init);
        const notice = { url, init, about: state.about };
        if (state.held) waiting.push(notice);
        else await deliver(notice);
        return new Response(null, { status: 200 });
      };
    },
    concerning: (about) => {
      state.about = about;
    },
    sent,
    deliveries: () => deliveries,
    handled,
    waiting,
    hold: (held) => {
      state.held = held;
    },
    holds: () => state.held,
    deliver,
  };
}
