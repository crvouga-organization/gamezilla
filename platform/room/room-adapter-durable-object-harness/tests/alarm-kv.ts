import { MemoryKv } from './memory-kv';

export class AlarmKv extends MemoryKv {
  alarm: number | null = null;
  rowsWritten = 0;

  async getAlarm(): Promise<number | null> {
    return this.alarm;
  }

  async setAlarm(ms: number): Promise<void> {
    this.rowsWritten += 1;
    this.alarm = ms;
  }

  async deleteAlarm(): Promise<void> {
    this.rowsWritten += 1;
    this.alarm = null;
  }

  override async put(key: string, value: unknown): Promise<void>;
  override async put(entries: Record<string, unknown>): Promise<void>;
  override async put(
    key: string | Record<string, unknown>,
    value?: unknown
  ): Promise<void> {
    this.rowsWritten += typeof key === 'string' ? 1 : Object.keys(key).length;
    if (typeof key === 'string') return super.put(key, value);
    return super.put(key);
  }

  override async delete(key: string): Promise<boolean> {
    this.rowsWritten += 1;
    return super.delete(key);
  }

  override async deleteAll(): Promise<void> {
    this.rowsWritten += this.values.size + (this.alarm === null ? 0 : 1);
    this.alarm = null;
    return super.deleteAll();
  }
}
