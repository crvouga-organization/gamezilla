import type { Serve } from '@libs/membership-scenarios-harness-ts/server-trouble';
import type { Turnstile } from '@libs/membership-scenarios-harness-ts/turnstile';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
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
  readonly struck: () => void;
}): LinkTrouble {
  const state: {
    armed: RequestTrouble | null;
    seen: number;
    underWay: number;
  } = { armed: null, seen: 0, underWay: 0 };
  const strikes = (kind: RequestTrouble['kind']): boolean => {
    const { armed, seen } = state;
    if (armed === null || armed.kind !== kind || seen !== armed.at)
      return false;
    state.armed = null;
    args.struck();
    return true;
  };
  const send = async (
    serve: Serve,
    url: string,
    init?: RequestInit
  ): Promise<Response> => {
    await args.turnstile.pause();
    state.seen += 1;
    if (strikes('never-arrives'))
      throw new TypeError('the request never arrived');
    const lost = strikes('answer-is-lost');
    const answer = await serve(url, init);
    if (lost) throw new TypeError('the answer was lost');
    return answer;
  };
  return {
    over: (serve) => async (url, init) => {
      state.underWay += 1;
      try {
        return await send(serve, url, init);
      } finally {
        state.underWay -= 1;
      }
    },
    expect: (trouble) => {
      assert.positiveInteger(trouble.at, 'requests are counted from one');
      state.armed = trouble;
      state.seen = 0;
    },
    calm: () => {
      state.armed = null;
    },
    isExpected: () => state.armed !== null,
    isBusy: () => state.underWay > 0,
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
  readonly handled: ReadonlySet<Notice>;
  readonly waiting: Notice[];
  readonly hold: (held: boolean) => void;
  readonly holds: () => boolean;
  readonly deliver: (notice: Notice) => Promise<void>;
};

const NOTICE_PATH = '/auth/apple/notifications';

export function createNoticeBox(): NoticeBox {
  const sent: Notice[] = [];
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
    handled,
    waiting,
    hold: (held) => {
      state.held = held;
    },
    holds: () => state.held,
    deliver,
  };
}
