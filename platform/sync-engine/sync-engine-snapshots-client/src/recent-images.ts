import { assert } from '@platform/assert-shared/singleton';
import type { Topic } from '@platform/pubsub-shared/topic';
import { compareCheckpoint } from '@platform/sync-engine-shared/push-applied';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import type { OwnSave, RowsByTable } from './list-positions';
import { rowKey } from './topic-numbers';

const MOST_IMAGES_KEPT = 500;

type Image = {
  readonly topic: Topic;
  readonly number: string;
  readonly row: QueryRow;
};

export class RecentImages {
  private readonly images = new Map<string, Image>();
  private timesChanged = 0;

  get version(): number {
    return this.timesChanged;
  }

  remember(topic: Topic, number: string, rows: RowsByTable<QueryRow>): void {
    assert.nonEmptyString(topic, 'an image arrives on a topic');
    this.timesChanged += 1;
    for (const [table, sent] of Object.entries(rows)) {
      for (const row of sent) {
        const key = rowKey(table, row['id']);
        this.images.delete(key);
        this.images.set(key, { topic, number, row });
      }
    }
    for (const key of this.images.keys()) {
      if (this.images.size <= MOST_IMAGES_KEPT) return;
      this.images.delete(key);
    }
  }

  since({
    numbers,
    rows,
  }: Pick<OwnSave, 'numbers' | 'rows'>): RowsByTable<QueryRow> {
    const found: Record<string, readonly QueryRow[]> = {};
    for (const [table, ids] of Object.entries(rows ?? {})) {
      const sent = ids.flatMap((id) => {
        const image = this.images.get(rowKey(table, id));
        const own = image === undefined ? undefined : numbers[image.topic];
        if (image === undefined || own === undefined) return [];
        return compareCheckpoint(image.number, own) < 0 ? [] : [image.row];
      });
      if (sent.length > 0) found[table] = sent;
    }
    return found;
  }
}
