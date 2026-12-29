import type { CommandCommit } from '@platform/room-shared/server-core-storage';
import type { LogEntry } from '@platform/room-shared/types';
import { CountingRoomStorage } from './counting-room-storage';

export type Interruption = 'before it was saved' | 'after it was saved';

export class BatchRoomStorage extends CountingRoomStorage {
  readonly saves: (readonly string[])[] = [];
  interruption: Interruption | null = null;

  override commitCommand(
    topic: string,
    commandId: string,
    entries: LogEntry[]
  ): Promise<void> {
    return this.commitCommands(topic, [{ commandId, entries }]);
  }

  async commitCommands(
    topic: string,
    commits: readonly CommandCommit[]
  ): Promise<void> {
    const interruption = this.interruption;
    this.interruption = null;
    if (interruption === 'before it was saved')
      throw new Error('the save was interrupted');
    for (const { commandId, entries } of commits)
      await super.commitCommand(topic, commandId, entries);
    this.saves.push(commits.map(({ commandId }) => commandId));
    if (interruption === 'after it was saved')
      throw new Error('the answer to the save was lost');
  }
}
