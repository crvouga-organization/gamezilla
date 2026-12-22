import { join } from 'node:path';
import {
  type Checkpoint,
  capturesOf,
} from '@libs/competitive-intelligence-shared-ts/campaign';
import type {
  Competitor,
  Evidence,
} from '@libs/competitive-intelligence-shared-ts/knowledge-model';
import {
  type Change,
  publishCaptures,
  renewObservations,
} from '@libs/competitive-intelligence-shared-ts/knowledge-publication';
import type { Run } from '@libs/competitive-intelligence-shared-ts/operations-model';
import { byId } from '@libs/competitive-intelligence-shared-ts/ordering';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  loadChanges,
  loadCompetitor,
  loadOurs,
  loadPolicy,
} from '../src/knowledge-store';
import { filesIn, removeFile, writeJson } from '../src/repository-files';
import { copyIntoRepository, KNOWLEDGE, pruneImages } from './workspace';

const KEPT_RUNS = 12;

type Owner = Pick<Competitor, 'id' | 'access' | 'evidence'>;

function loadOwner(id: string): Owner {
  if (id !== 'ours') return loadCompetitor(KNOWLEDGE, id);
  const note = 'Our own deployed product.';
  return {
    id,
    evidence: loadOurs(KNOWLEDGE).evidence,
    access: {
      images: 'repository',
      imageReason: note,
      automation: 'allowed',
      note,
    },
  };
}

function saveOwner(
  id: string,
  evidence: Evidence[],
  confirmed: readonly string[]
): void {
  if (id === 'ours') {
    writeJson(join(KNOWLEDGE, 'ours.json'), {
      ...loadOurs(KNOWLEDGE),
      evidence,
    });
    return;
  }
  const record = { ...loadCompetitor(KNOWLEDGE, id), evidence };
  writeJson(join(KNOWLEDGE, 'competitors', `${id}.json`), {
    ...record,
    observations: renewObservations(record, confirmed),
  });
}

function appendChanges(found: readonly Change[]): void {
  if (found.length === 0) return;
  const known = new Map(
    loadChanges(KNOWLEDGE).changes.map((entry) => [entry.id, entry])
  );
  for (const change of found)
    if (!known.has(change.id)) known.set(change.id, change);
  writeJson(join(KNOWLEDGE, 'changes.json'), {
    changes: [...known.values()].sort(byId),
  });
}

function acceptOne(run: Checkpoint, id: string, replace: boolean): string {
  const captures = capturesOf(run, id);
  if (captures.length === 0) return `${id}: nothing complete to accept`;
  const owner = loadOwner(id);
  const fresh = new Set(captures.map((capture) => capture.id));
  const evidence = replace
    ? owner.evidence.filter((entry) => !fresh.has(entry.id))
    : owner.evidence;
  const result = publishCaptures(
    { ...owner, evidence },
    captures,
    loadPolicy(KNOWLEDGE).capture,
    loadChanges(KNOWLEDGE).changes
  );
  for (const image of result.images) copyIntoRepository(image.from, image.to);
  saveOwner(id, [...result.evidence], result.confirmed);
  appendChanges(result.changes);
  pruneImages(id, result.evidence);
  return `${id}: ${String(result.added)} new, ${String(result.confirmed.length)} confirmed, ${String(result.changes.length)} changed, ${String(result.reused)} reused`;
}

export function accept(run: Checkpoint, replace: boolean): string[] {
  const owners = [...new Set(run.units.map((unit) => unit.competitor))];
  return owners.map((id) => acceptOne(run, id, replace));
}

export function recordRun(run: Checkpoint, finishedAt: string): void {
  const record: Run = {
    id: run.id,
    startedAt: run.startedAt,
    finishedAt,
    scope: run.scope,
    units: run.units.map((unit) => ({
      id: unit.id,
      status: unit.status === 'waiting' ? 'failed' : unit.status,
      attempts: unit.attempts,
      detail: unit.detail.slice(0, 200),
    })),
  };
  const folder = join(KNOWLEDGE, 'runs');
  writeJson(join(folder, `${run.id}.json`), record);
  const names = filesIn(folder).map((file) => file.path);
  for (const name of names.slice(0, -KEPT_RUNS)) removeFile(join(folder, name));
}

export function reviewChange(
  id: string,
  review: 'meaningful' | 'noise',
  note: string
): string {
  const { changes } = loadChanges(KNOWLEDGE);
  const change = present(
    changes.find((entry) => entry.id === id),
    `change ${id}`
  );
  writeJson(join(KNOWLEDGE, 'changes.json'), {
    changes: changes.map((entry) =>
      entry === change ? { ...entry, review, note } : entry
    ),
  });
  return review === 'noise'
    ? `${id}: recorded as noise. The same appearance will not be reported again.`
    : `${id}: recorded as meaningful. Update the manifest description and the records it supports, then explore and accept with --replace.`;
}
