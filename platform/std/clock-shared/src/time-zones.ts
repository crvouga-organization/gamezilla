export const TIME_ZONES = [
  'UTC',
  'America/New_York',
  'America/Havana',
  'America/St_Johns',
  'Asia/Kolkata',
  'Australia/Lord_Howe',
  'Europe/London',
  'Pacific/Kiritimati',
  'Pacific/Pago_Pago',
] as const;

export type TimeZone = (typeof TIME_ZONES)[number];

type Sunday = {
  readonly month: number;
  readonly nth: number;
  readonly utcMinutes: number;
};

type LocalClock = {
  readonly minutes: number;
  readonly summer?: {
    readonly ahead: number;
    readonly from: Sunday;
    readonly until: Sunday;
  };
};

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const WEEK_DAYS = 7;
const MARCH = 2;
const APRIL = 3;
const OCTOBER = 9;
const NOVEMBER = 10;
const THE_ONE_BEFORE_THE_FIRST = 0;

const CLOCKS: Readonly<Record<TimeZone, LocalClock>> = {
  UTC: { minutes: 0 },
  'America/New_York': {
    minutes: -300,
    summer: {
      ahead: 60,
      from: { month: MARCH, nth: 2, utcMinutes: 420 },
      until: { month: NOVEMBER, nth: 1, utcMinutes: 360 },
    },
  },
  'America/Havana': {
    minutes: -300,
    summer: {
      ahead: 60,
      from: { month: MARCH, nth: 2, utcMinutes: 300 },
      until: { month: NOVEMBER, nth: 1, utcMinutes: 300 },
    },
  },
  'America/St_Johns': {
    minutes: -210,
    summer: {
      ahead: 60,
      from: { month: MARCH, nth: 2, utcMinutes: 330 },
      until: { month: NOVEMBER, nth: 1, utcMinutes: 270 },
    },
  },
  'Asia/Kolkata': { minutes: 330 },
  'Australia/Lord_Howe': {
    minutes: 630,
    summer: {
      ahead: 30,
      from: { month: OCTOBER, nth: 1, utcMinutes: -510 },
      until: { month: APRIL, nth: 1, utcMinutes: -540 },
    },
  },
  'Europe/London': {
    minutes: 0,
    summer: {
      ahead: 60,
      from: { month: APRIL, nth: THE_ONE_BEFORE_THE_FIRST, utcMinutes: 60 },
      until: {
        month: NOVEMBER,
        nth: THE_ONE_BEFORE_THE_FIRST,
        utcMinutes: 60,
      },
    },
  },
  'Pacific/Kiritimati': { minutes: 840 },
  'Pacific/Pago_Pago': { minutes: -660 },
};

function instantOf({ month, nth, utcMinutes }: Sunday, year: number): number {
  const monthStart = Date.UTC(year, month, 1);
  const untilSunday =
    (WEEK_DAYS - new Date(monthStart).getUTCDay()) % WEEK_DAYS;
  const days = untilSunday + WEEK_DAYS * (nth - 1);
  return monthStart + days * DAY_MS + utcMinutes * MINUTE_MS;
}

function minutesAhead({ summer }: LocalClock, instant: number): number {
  if (summer === undefined) return 0;
  const year = new Date(instant).getUTCFullYear();
  const from = instantOf(summer.from, year);
  const until = instantOf(summer.until, year);
  const isSummer =
    from < until
      ? instant >= from && instant < until
      : instant >= from || instant < until;
  return isSummer ? summer.ahead : 0;
}

export function offsetMs(zone: TimeZone, instant: number): number {
  const clock = CLOCKS[zone];
  return (clock.minutes + minutesAhead(clock, instant)) * MINUTE_MS;
}
