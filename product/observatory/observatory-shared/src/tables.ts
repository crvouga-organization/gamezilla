import { defineTable } from '@platform/db-schema-shared/define-table';

export const observatoryLiveSessions = defineTable({
  domain: 'population',
  name: 'population_live_sessions',
  columns: {
    account_id: 'text',
    device_id: 'text',
    place: 'text',
    activity: 'text',
    game: 'text',
    heartbeat_at: 'timestamp',
    frame: 'text',
    frame_at: 'timestamp',
  },
  uniqueIndexes: [['account_id', 'device_id']],
  partialIndexes: [
    {
      columns: ['heartbeat_at'],
      whereNull: ['deleted_at'],
    },
  ],
});
export const OBSERVATORY_TABLES = [observatoryLiveSessions] as const;
