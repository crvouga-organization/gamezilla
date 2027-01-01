import type { CommandDedupOutcome } from '@platform/room-shared/server-core-storage';
import type { LogEntry } from '@platform/room-shared/types';
import { type StoredLogEntry, stripStoredCid } from './event-rows';

const MAX_ABSENT_DEDUP = 256;

export class DedupOutcomeCache {
  private readonly decided = new Map<string, CommandDedupOutcome>();
  private readonly absent = new Set<string>();

  get(commandId: string): CommandDedupOutcome | undefined {
    return this.decided.get(commandId);
  }

  hasAbsent(commandId: string): boolean {
    return this.absent.has(commandId);
  }

  noteAbsent(commandId: string): void {
    if (this.absent.size >= MAX_ABSENT_DEDUP) {
      const oldest = this.absent.values().next().value;
      if (oldest !== undefined) this.absent.delete(oldest);
    }
    this.absent.add(commandId);
  }

  forgetAbsent(commandId: string): void {
    this.absent.delete(commandId);
  }

  set(commandId: string, outcome: CommandDedupOutcome): void {
    this.absent.delete(commandId);
    this.decided.set(commandId, outcome);
  }

  noteCommitted(stored: StoredLogEntry): LogEntry {
    const { entry, commandId } = stripStoredCid(stored);
    if (commandId === undefined) return entry;
    const known = this.decided.get(commandId);
    const earlier = known?.kind === 'committed' ? known.entries : [];
    if (entry.seq > (earlier.at(-1)?.seq ?? 0)) {
      this.set(commandId, {
        kind: 'committed',
        entries: [...earlier, entry],
      });
    }
    return entry;
  }

  clear(): void {
    this.decided.clear();
    this.absent.clear();
  }

  clearAbsent(): void {
    this.absent.clear();
  }
}
