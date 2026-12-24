// @io-wall-ok filesystem
import { Database } from 'bun:sqlite';
import { chmodSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { field, SetupError } from '@platform/os-server/tool-form';
import { MOBILE_VALIDATORS as validate } from '../mobile-release-config';
import type { Project } from '../mobile-release-setup-io';

type Checkpoint = {
  team: string;
  bundle: string;
  issuer: string;
  step: string;
};

function withProgress<T>(
  p: Pick<Project, 'vault' | 'prepareVault'>,
  use: (db: Database) => T
) {
  try {
    p.prepareVault();
    const path = join(p.vault, 'testflight.sqlite');
    const db = new Database(path, {
      create: true,
    });
    try {
      chmodSync(path, 0o600);
      db.run(
        'CREATE TABLE IF NOT EXISTS progress (repo TEXT PRIMARY KEY, team TEXT, bundle TEXT, issuer TEXT, step TEXT)'
      );
      db.run(
        'CREATE TABLE IF NOT EXISTS drafts (repo TEXT, task TEXT, name TEXT, value TEXT, PRIMARY KEY(repo, task, name))'
      );
      db.run(
        'CREATE TABLE IF NOT EXISTS uploads (scope TEXT, slot TEXT, sealed BLOB, PRIMARY KEY(scope, slot))'
      );
      return use(db);
    } finally {
      db.close();
    }
  } catch (error) {
    if (error instanceof SetupError) throw error;
    throw new SetupError(
      'Cannot access saved mobile progress. Check the signing folder permissions and free space on this host.'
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

const fields = {
  ios: ['team', 'bundle', 'issuer', 'keyId', 'group', 'sign'],
  reuse: ['team'],
  android: ['project', 'key'],
  ads: [
    'ADSENSE_CLIENT_ID',
    'ADMOB_ANDROID_APP_ID',
    'ADMOB_ANDROID_UNIT',
    'ADMOB_IOS_APP_ID',
    'ADMOB_IOS_UNIT',
  ],
  links: ['fingerprint'],
} as const;
type Task = keyof typeof fields;
export type Draft = Partial<Record<(typeof fields)[Task][number], string>>;
export function drafts(p: Project, task: Task) {
  const values: Draft = {};
  if (p.vault)
    withProgress(p, (db) => {
      const read = db.query<{ value: string }, [string, string, string]>(
        'SELECT value FROM drafts WHERE repo=? AND task=? AND name=?'
      );
      for (const name of fields[task]) {
        const row = read.get(p.repo, task, name);
        if (row) values[name] = row.value;
      }
    });
  return {
    values,
    save(data: FormData) {
      for (const name of fields[task]) {
        if (!data.has(name)) continue;
        const value = field(data, name);
        if (value.length > 2048)
          throw new SetupError(
            'Shorten the ' + name + ' field to save this draft.'
          );
        values[name] = value;
      }
      if (p.vault)
        withProgress(p, (db) =>
          db.transaction(() => {
            for (const name of fields[task]) {
              if (data.has(name))
                db.run(
                  'INSERT OR REPLACE INTO drafts (repo,task,name,value) VALUES (?,?,?,?)',
                  [p.repo, task, name, values[name] ?? '']
                );
            }
          })()
        );
    },
    clear() {
      if (p.vault)
        withProgress(p, (db) =>
          db.run('DELETE FROM drafts WHERE repo=? AND task=?', [p.repo, task])
        );
      for (const name of fields[task]) delete values[name];
    },
  };
}

export function uploads(
  p: Pick<Project, 'vault' | 'prepareVault'>,
  id: string
) {
  return {
    save(name: string, seal: () => Buffer) {
      withProgress(p, (db) =>
        db.run('INSERT OR REPLACE INTO uploads VALUES (?,?,?)', [
          id,
          name,
          seal(),
        ])
      );
    },
    read(name: string) {
      return withProgress(
        p,
        (db) =>
          db
            .query<{ sealed: Uint8Array }, [string, string]>(
              'SELECT sealed FROM uploads WHERE scope=? AND slot=?'
            )
            .get(id, name)?.sealed
      );
    },
    remove(name?: string) {
      withProgress(p, (db) =>
        db.run('DELETE FROM uploads WHERE scope=? AND (? IS NULL OR slot=?)', [
          id,
          name ?? null,
          name ?? null,
        ])
      );
    },
  };
}
