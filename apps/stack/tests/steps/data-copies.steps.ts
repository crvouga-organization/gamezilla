// @io-wall-ok clock timers

import { expect } from 'bun:test';
import {
  databaseOf,
  FRESH_BACKUP_WINDOW_MS,
  freshBackup,
  recentBackups,
} from '@product/infra-shared/planetscale-backups';
import { wallClock } from '@platform/clock-shared/wall';
import { Then } from './define';
import { liveSecret } from './live-secrets';

Then(
  'the main store of saved records has a successful backup started in the last 24 hours',
  async (w) => {
    const at = databaseOf(w.deployed());
    const nowMs = wallClock.now();
    const backups = await recentBackups({
      fetch: (input, init) => w.http.fetch(input, init),
      token: {
        id: await liveSecret(w, 'PLANETSCALE_SERVICE_TOKEN_ID'),
        token: await liveSecret(w, 'PLANETSCALE_SERVICE_TOKEN'),
      },
      at,
      nowMs,
    });
    const fresh = freshBackup(backups, nowMs);
    expect(
      fresh?.id ?? null,
      `${at.database}: no successful backup started in the last ${String(FRESH_BACKUP_WINDOW_MS / 3_600_000)} hours (found ${String(backups.length)}: ${backups.map((b) => `${b.id} ${b.state}`).join(', ') || 'none'})`
    ).not.toBeNull();
  }
);
