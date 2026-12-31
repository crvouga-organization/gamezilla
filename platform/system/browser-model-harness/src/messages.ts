import type { BrowserThread } from './browser-thread';
import type { Arrivals, Lasts } from './pace';
import { inOrder } from './pace';

export type OnTheWay = (data: unknown) => readonly unknown[];

export type MessageEnd = {
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  onclose: (() => void) | null;
  readonly postMessage: (data: unknown) => void;
  readonly start: () => void;
  readonly close: () => void;
  readonly addEventListener: (type: string, listener: () => void) => void;
};

type Way = { readonly onTheWay: OnTheWay; readonly lasts: Lasts };

type OpenEnd = MessageEnd & {
  readonly receive: (data: unknown) => void;
  readonly hearClosing: () => void;
};

export type PortTerms = {
  readonly announcesClosing: boolean;
  readonly lasts: (channel: string) => Lasts;
  readonly toFirst: OnTheWay;
  readonly toSecond: OnTheWay;
};

function openEnd(
  thread: BrowserThread,
  other: () => OpenEnd,
  { onTheWay, lasts }: Way
): OpenEnd {
  const inbox: unknown[] = [];
  const arrivals = inOrder(thread, lasts);
  const closings: (() => void)[] = [];
  const state = { isOpen: true, isStarted: false };
  const deliver = (): void => {
    if (!state.isOpen || !state.isStarted || inbox.length === 0) return;
    end.onmessage?.({ data: inbox.shift() });
  };
  const close = (): void => {
    if (!state.isOpen) return;
    state.isOpen = false;
    other().hearClosing();
  };
  const end: OpenEnd = {
    onmessage: null,
    onclose: null,
    postMessage: (data) => {
      if (!state.isOpen) return;
      thread.touch();
      for (const sent of onTheWay(structuredClone(data))) other().receive(sent);
    },
    receive: (data) =>
      arrivals(() => {
        inbox.push(data);
        deliver();
      }),
    start: () => {
      if (state.isStarted) return;
      state.isStarted = true;
      for (const _ of inbox) thread.later(deliver);
    },
    close,
    addEventListener: (type, listener) => {
      if (type === 'close') closings.push(listener);
    },
    hearClosing: () =>
      arrivals(() => {
        end.onclose?.();
        for (const listener of closings) listener();
      }),
  };
  thread.onEnd(close);
  return end;
}

export function connectPorts(
  first: BrowserThread,
  second: BrowserThread,
  { announcesClosing, lasts, toFirst, toSecond }: PortTerms
): readonly [MessageEnd, MessageEnd] {
  const heard = (end: OpenEnd): OpenEnd =>
    announcesClosing ? end : { ...end, hearClosing: () => undefined };
  const one: OpenEnd = openEnd(first, () => heard(two), {
    onTheWay: toSecond,
    lasts: lasts(`${second.name} > ${first.name}`),
  });
  const two: OpenEnd = openEnd(second, () => heard(one), {
    onTheWay: toFirst,
    lasts: lasts(`${first.name} > ${second.name}`),
  });
  return [one, two];
}

type Channel = Pick<MessageEnd, 'onmessage' | 'postMessage' | 'close'>;

type Member = {
  readonly thread: BrowserThread;
  readonly channel: Channel;
  readonly from: Map<Member, Arrivals>;
};

type Room = Set<Member>;

export type BroadcastChannels = {
  readonly constructorFor: (thread: BrowserThread) => (name: string) => Channel;
  readonly openedBy: (thread: BrowserThread) => readonly string[];
};

type Ways = Pick<Way, 'onTheWay'> & Pick<PortTerms, 'lasts'>;

function enter(
  room: Room,
  thread: BrowserThread,
  { onTheWay, lasts }: Ways
): Channel {
  const arrivalsAt = ({ from, thread: reader }: Member): Arrivals => {
    const known = from.get(member);
    if (known !== undefined) return known;
    const channel = `${thread.name} >> ${reader.name}`;
    const arrivals = inOrder(reader, lasts(channel));
    from.set(member, arrivals);
    return arrivals;
  };
  const sendTo = (to: Member, data: unknown): void =>
    arrivalsAt(to)(() => {
      if (room.has(to)) to.channel.onmessage?.({ data });
    });
  const member: Member = {
    thread,
    from: new Map(),
    channel: {
      onmessage: null,
      postMessage: (data) => {
        if (thread.isOver()) return;
        thread.touch();
        if (!room.has(member))
          throw new DOMException('the channel is closed', 'InvalidStateError');
        for (const sent of onTheWay(structuredClone(data)))
          for (const other of room) if (other !== member) sendTo(other, sent);
      },
      close: () => {
        room.delete(member);
      },
    },
  };
  room.add(member);
  thread.onEnd(() => room.delete(member));
  return member.channel;
}

export function createBroadcastChannels(ways: Ways): BroadcastChannels {
  const rooms = new Map<string, Room>();
  return {
    constructorFor: (thread) => {
      function OpenChannel(name: string): Channel {
        const room = rooms.get(name) ?? new Set<Member>();
        rooms.set(name, room);
        return enter(room, thread, ways);
      }
      return OpenChannel;
    },
    openedBy: (thread) =>
      [...rooms].flatMap(([name, room]) =>
        [...room].flatMap((member) => (member.thread === thread ? [name] : []))
      ),
  };
}
