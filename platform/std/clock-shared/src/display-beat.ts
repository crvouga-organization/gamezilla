import { assert } from '@platform/assert-shared/singleton';
import type { Clock } from './types';

const NOISE_MS = 2;
const LONGEST_GAP_MS = 40;
const BELIEVED_FROM = 3;
const REMEMBERED_GAPS = 64;
const PULL = 0.1;
const OFFSETS_COMPARED = 128;
const CLOCK_WAS_SET_MS = 50;
const MOST_PER_SECOND = 120;

export type DisplayBeat = {
  readonly at: number;
  readonly everyMs: number;
};

export function isDisplayBeat(value: unknown): value is DisplayBeat {
  return (
    typeof value === 'object' &&
    value !== null &&
    'at' in value &&
    'everyMs' in value &&
    Number.isFinite(value.at) &&
    Number.isFinite(value.everyMs) &&
    Number(value.everyMs) > 0
  );
}

export function nearestBeat(beat: DisplayBeat, moment: number): number {
  assert.positive(beat.everyMs, 'a display refreshes at a positive interval');
  const beats = Math.round((moment - beat.at) / beat.everyMs);
  return beat.at + beats * beat.everyMs;
}

export function beatAfter(beat: DisplayBeat, moment: number): number {
  const nearest = nearestBeat(beat, moment);
  return nearest > moment ? nearest : nearest + beat.everyMs;
}

export function pictureEveryMs({ everyMs }: DisplayBeat): number {
  assert.positive(everyMs, 'a display refreshes at a positive interval');
  const beats = Math.floor(1000 / MOST_PER_SECOND / everyMs + 0.1);
  return Math.max(1, beats) * everyMs;
}

export function isPictureLate(
  beat: DisplayBeat,
  madeFor: number,
  seenAt: number
): boolean {
  return seenAt - madeFor > pictureEveryMs(beat) - beat.everyMs / 2;
}

function smallestLately() {
  let before = Number.POSITIVE_INFINITY;
  let current = Number.POSITIVE_INFINITY;
  let compared = 0;
  const startOver = (kept: number) => {
    before = kept;
    current = Number.POSITIVE_INFINITY;
    compared = 0;
  };
  return (value: number): number => {
    assert.number(value, 'only finite values can be compared');
    if (value - Math.min(before, current) > CLOCK_WAS_SET_MS)
      startOver(Number.POSITIVE_INFINITY);
    if (compared === OFFSETS_COMPARED) startOver(current);
    compared += 1;
    current = Math.min(current, value);
    return Math.min(before, current);
  };
}

export class DisplayRhythm {
  private readonly smallestOffset = smallestLately();
  private offsetMs = 0;
  private toldAt = Number.NaN;
  private seenAt = Number.NaN;
  private everyMs = Number.NaN;
  private gaps = 0;

  constructor(private readonly clock: Clock) {}

  note(frameAt: number): number {
    const now = this.clock.now();
    assert.number(now, 'the time of a frame must be finite');
    if (!Number.isFinite(frameAt)) return now;
    this.learn(frameAt - this.toldAt);
    this.toldAt = frameAt;
    this.seenAt = this.regular(frameAt);
    this.offsetMs = this.steady(this.smallestOffset(now - this.seenAt));
    return this.seenAt + this.offsetMs;
  }

  beat(): DisplayBeat | undefined {
    const { everyMs, gaps, offsetMs, seenAt } = this;
    if (gaps < BELIEVED_FROM) return undefined;
    return { at: seenAt + offsetMs, everyMs };
  }

  private steady(offsetMs: number): number {
    assert.number(offsetMs, 'a frame lies at a finite distance to the clock');
    const off = offsetMs - this.offsetMs;
    if (this.gaps < BELIEVED_FROM || Math.abs(off) > CLOCK_WAS_SET_MS)
      return offsetMs;
    return this.offsetMs + off * PULL;
  }

  private regular(frameAt: number): number {
    assert.number(frameAt, 'a frame has a finite time');
    if (this.gaps < BELIEVED_FROM) return frameAt;
    const beat = { at: this.seenAt, everyMs: this.everyMs };
    const expected = nearestBeat(beat, frameAt);
    const off = frameAt - expected;
    return Math.abs(off) <= NOISE_MS ? expected + off * PULL : frameAt;
  }

  private learn(gapMs: number): void {
    assert.nonNegative(this.gaps, 'a rhythm is learnt from gaps');
    if (!(gapMs > 0) || gapMs > LONGEST_GAP_MS) return;
    const skipped = Math.max(1, Math.round(gapMs / this.everyMs));
    const off = gapMs / skipped - this.everyMs;
    if (Math.abs(off) <= NOISE_MS) {
      this.gaps = Math.min(REMEMBERED_GAPS, this.gaps + 1);
      this.everyMs += off / this.gaps;
    } else if (this.gaps >= 1) this.gaps = Math.floor(this.gaps / 2);
    else {
      this.gaps = 1;
      this.everyMs = gapMs;
    }
  }
}
