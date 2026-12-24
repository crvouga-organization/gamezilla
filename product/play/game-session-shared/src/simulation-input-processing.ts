import type { SimulationInput } from '@platform/turn-game-shared/simulation';

type InputIdentity = Pick<
  SimulationInput<unknown>,
  'playerId' | 'sequence' | 'tick'
>;

export class SimulationInputProcessing {
  private readonly pending = new Map<string, InputIdentity & { at: number }>();

  constructor(private readonly capacity: number) {
    if (!Number.isSafeInteger(capacity) || capacity < 1)
      throw new Error('invalid simulation input processing capacity');
  }

  record(input: InputIdentity, at: number): boolean {
    const key = this.key(input);
    if (
      !Number.isFinite(at) ||
      this.pending.has(key) ||
      this.pending.size >= this.capacity
    )
      return false;
    const { playerId, sequence, tick } = input;
    this.pending.set(key, { playerId, sequence, tick, at });
    return true;
  }

  pendingSamples(): boolean {
    return this.pending.size > 0;
  }

  applied(
    tick: number,
    inputs: readonly InputIdentity[],
    at: number
  ): number[] {
    const samples: number[] = [];
    for (const input of inputs) {
      const key = this.key(input);
      const received = this.pending.get(key);
      this.pending.delete(key);
      if (
        received === undefined ||
        received.tick !== tick ||
        input.tick !== tick
      )
        continue;
      const elapsed = at - received.at;
      if (Number.isFinite(elapsed) && elapsed >= 0) samples.push(elapsed);
    }
    this.removeObsolete(tick, inputs);
    return samples;
  }

  private removeObsolete(tick: number, inputs: readonly InputIdentity[]): void {
    if (!this.pending.size) return;
    const applied = new Map<string, number>();
    for (const { playerId, sequence } of inputs)
      applied.set(playerId, Math.max(sequence, applied.get(playerId) ?? 0));
    for (const [key, received] of this.pending)
      if (
        received.tick <= tick ||
        received.sequence <= (applied.get(received.playerId) ?? 0)
      )
        this.pending.delete(key);
  }

  clear(): void {
    this.pending.clear();
  }

  private key(input: InputIdentity): string {
    return `${input.playerId}:${input.sequence}`;
  }
}
