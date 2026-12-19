// @io-wall-ok filesystem clock
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Feedback,
  feedback,
  type Library,
  type Manifest,
  manifest,
  type Scenario,
} from '@pkgs/experience-harness-ts/contracts';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { renameReplacing } from '@pkgs/fs-server-ts/rename-replacing';
import { coverage } from './coverage';
import { storage } from './environment';
import { version } from './version';
export function files(m: Manifest) {
  return [
    'manifest.json',
    ...m.media.map((v) => v.file),
    ...m.traces,
    ...(m.contact ? [m.contact] : []),
    ...m.timeline.flatMap((s) => s.shots.flatMap((c) => [c.image, c.thumb])),
  ];
}
export function readLibrary(specs: Scenario[]): Library {
  mkdirSync(storage, { recursive: true });
  const runs: Manifest[] = [],
    problems: string[] = [],
    notes: Feedback[] = [];
  for (const dir of new Bun.Glob('*/*/*/').scanSync({
    cwd: storage,
    onlyFiles: false,
  })) {
    const run = dir.replace(/\/$/, '');
    try {
      const m = manifest.parse(
        JSON.parse(readFileSync(join(storage, run, 'manifest.json'), 'utf8'))
      );
      if (m.run !== run) throw Error('Run path mismatch');
      const lost = files(m).filter((f) => !existsSync(join(storage, run, f)));
      if (lost.length && m.status !== 'running') {
        problems.push(run + ' missing ' + lost.length + ' files');
        m.media = m.media.filter((v) => !lost.includes(v.file));
        m.status = 'failed';
      }
      runs.push(m);
      const path = join(storage, run, 'feedback.json');
      if (existsSync(path))
        notes.push(
          ...feedback.array().parse(JSON.parse(readFileSync(path, 'utf8')))
        );
    } catch (e) {
      problems.push(run + ' · ' + String(e).slice(0, 120));
    }
  }
  runs.sort((a, b) => b.started.localeCompare(a.started, 'en'));
  const v = version();
  return {
    schema: 1,
    version: v,
    runs,
    coverage: coverage(specs, runs, v, notes),
    problems,
    feedback: notes,
  };
}
export function noteTarget(lib: Library, data: unknown) {
  const note = feedback.parse(data);
  const m = lib.runs.find(
    (r) =>
      r.run === note.run &&
      r.scenario.id === note.scenario &&
      r.version.revision === note.version
  );
  const step = m?.timeline.find((s) => s.id === note.step);
  if (
    !m ||
    !step ||
    note.at < step.start - 0.002 ||
    note.at > step.end + 0.05 ||
    note.expected !== step.expected
  )
    throw Error('Invalid feedback target');
  const shot = step.shots.find((c) => c.actor === note.actor);
  if (note.actor !== 'all' && !shot) throw Error('Unknown perspective');
  const images = shot?.image ?? step.shots.map((c) => c.image).join(', ');
  if (images !== note.image) throw Error('Unknown image');
  return { m, note };
}
export function saveNote(lib: Library, data: unknown) {
  const { m, note } = noteTarget(lib, data);
  const path = join(storage, m.run, 'feedback.json');

  const notes = lib.feedback.filter((n) => n.run === note.run);
  writeFileSync(path + '.tmp', JSON.stringify([...notes, note], null, 2));
  renameReplacing(path + '.tmp', path);
}
export function clean(lib: Library, days: number) {
  if (!Number.isFinite(days) || days < 1 || lib.problems.length)
    throw Error('Check retention days and library integrity before cleanup');
  for (const m of lib.runs) {
    if (
      m.status === 'running' ||
      lib.feedback.some((n) => n.run === m.run) ||
      Date.parse(m.started) >= Date.now() - days * 86400000
    )
      continue;
    if (!/^[a-f0-9-]+\/[a-z0-9-]+\/[a-f0-9-]{36}$/.test(m.run)) continue;
    removeTree(join(storage, m.run));
  }
}
