// @io-wall-ok filesystem
import { Database } from 'bun:sqlite';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { SetupError } from '@pkgs/os-server-ts/tool-form';
import { MOBILE_VALIDATORS as validate } from '../mobile-release-config';
import type { Project } from '../mobile-release-setup-io';

type Checkpoint = {
  team: string;
  bundle: string;
  issuer: string;
  step: string;
};

function withProgress<T>(p: Project, use: (db: Database) => T) {
  try {
    p.prepareVault();
    const db = new Database(join(p.vault, 'testflight.sqlite'), {
      create: true,
    });
    try {
      db.run(
        'CREATE TABLE IF NOT EXISTS progress (repo TEXT PRIMARY KEY, team TEXT, bundle TEXT, issuer TEXT, step TEXT)'
      );
      return use(db);
    } finally {
      db.close();
    }
  } catch {
    throw new SetupError(
      'Cannot access saved TestFlight progress. Check the signing folder permissions and free space on this host.'
    );
  }
}

export function loadProgress(p: Project) {
  if (!p.vault || !existsSync(join(p.vault, 'testflight.sqlite'))) return;
  const saved = withProgress(p, (db) =>
    db
      .query<Checkpoint, [string]>(
        'SELECT team, bundle, issuer, step FROM progress WHERE repo = ?'
      )
      .get(p.repo)
  );
  if (
    saved &&
    !validate.appleTeamId(saved.team) &&
    !validate.appleBundleId(saved.bundle) &&
    (!saved.issuer || !validate.ascIssuerId(saved.issuer))
  )
    return saved;
  return;
}

export function saveProgress(p: Project, saved?: Checkpoint) {
  if (!p.vault) return;
  withProgress(p, (db) => {
    if (saved)
      db.run(
        'INSERT OR REPLACE INTO progress (repo, team, bundle, issuer, step) VALUES (?, ?, ?, ?, ?)',
        [p.repo, saved.team, saved.bundle, saved.issuer, saved.step]
      );
    else db.run('DELETE FROM progress WHERE repo = ?', [p.repo]);
  });
}
