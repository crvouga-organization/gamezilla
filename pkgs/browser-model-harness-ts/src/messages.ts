import type { BrowserThread } from './browser-thread';

const ON_THE_WAY_MS = 1;

export type OnTheWay = (data: unknown) => readonly unknown[];

export type MessageEnd = {
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  onclose: (() => void) | null;
  readonly postMessage: (data: unknown) => void;
  readonly start: () => void;
  readonly close: () => void;
  readonly addEventListener: (type: string, listener: () => void) => void;
};

type OpenEnd = MessageEnd & {
  readonly receive: (data: unknown) => void;
  readonly hearClosing: () => void;
};

export type PortTerms = {
  readonly announcesClosing: boolean;
  readonly toFirst: OnTheWay;
  readonly toSecond: OnTheWay;
};

function openEnd(
  thread: BrowserThread,
  other: () => OpenEnd,
  onTheWay: OnTheWay
): OpenEnd {
  const inbox: unknown[] = [];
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
    receive: (data) => {
      inbox.push(data);
      thread.later(deliver, ON_THE_WAY_MS);
    },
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
      thread.later(() => {
        end.onclose?.();
        for (const listener of closings) listener();
      }, ON_THE_WAY_MS),
  };
  thread.onEnd(close);
  return end;
}

export function connectPorts(
  first: BrowserThread,
  second: BrowserThread,
  { announcesClosing, toFirst, toSecond }: PortTerms
): readonly [MessageEnd, MessageEnd] {
  const heard = (end: OpenEnd): OpenEnd =>
    announcesClosing ? end : { ...end, hearClosing: () => undefined };
  const one: OpenEnd = openEnd(first, () => heard(two), toSecond);
  const two: OpenEnd = openEnd(second, () => heard(one), toFirst);
  return [one, two];
}

type Channel = Pick<MessageEnd, 'onmessage' | 'postMessage' | 'close'>;

type Member = { readonly thread: BrowserThread; readonly channel: Channel };

type Room = Set<Member>;

export type BroadcastChannels = {
  readonly constructorFor: (thread: BrowserThread) => (name: string) => Channel;
  readonly openedBy: (thread: BrowserThread) => readonly string[];
};

function sendTo(room: Room, to: Member, data: unknown): void {
  to.thread.later(() => {
    if (room.has(to)) to.channel.onmessage?.({ data });
  }, ON_THE_WAY_MS);
}

function enter(room: Room, thread: BrowserThread, onTheWay: OnTheWay): Channel {
  const member: Member = {
    thread,
    channel: {
      onmessage: null,
      postMessage: (data) => {
        if (thread.isOver()) return;
        thread.touch();
        if (!room.has(member))
          throw new DOMException('the channel is closed', 'InvalidStateError');
        for (const sent of onTheWay(structuredClone(data)))
          for (const other of room)
            if (other !== member) sendTo(room, other, sent);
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

export function createBroadcastChannels(onTheWay: OnTheWay): BroadcastChannels {
  const rooms = new Map<string, Room>();
  return {
    constructorFor: (thread) => {
      function OpenChannel(name: string): Channel {
        const room = rooms.get(name) ?? new Set<Member>();
        rooms.set(name, room);
        return enter(room, thread, onTheWay);
      }
      return OpenChannel;
    },
    openedBy: (thread) =>
      [...rooms].flatMap(([name, room]) =>
        [...room].flatMap((member) => (member.thread === thread ? [name] : []))
      ),
  };
}
