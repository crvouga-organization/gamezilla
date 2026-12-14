// @io-wall-ok filesystem random
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { field, SetupError, type Tool } from '@pkgs/os-server-ts/tool-form';
import type { Project as MobileProject } from '../mobile-release-setup-io';
import { uploads } from './progress';

type Project = Pick<MobileProject, 'vault' | 'prepareVault' | 'repo'>;
type View = ReturnType<Tool['view']>;
function scope(p: Project, view: View) {
  return 'team' in view && 'bundle' in view
    ? JSON.stringify([p.repo, view.team, view.bundle])
    : '';
}
function slot(view: View) {
  if (view.step === 'key') return 'pem';
  if (view.step === 'sign') return 'cert';
  return;
}
function validate(next: File, name: string) {
  if (
    !next.size ||
    next.size > 262144 ||
    !next.name.toLowerCase().endsWith(name === 'pem' ? '.p8' : '.p12')
  )
    throw new SetupError(
      'Choose a nonempty signing file of the requested type, up to 256 KiB.'
    );
}

function store(p: Project, id: string, name: string, bytes: Buffer) {
  uploads(p, id).save(name, () => {
    const path = join(p.vault, 'uploads.key');
    if (!existsSync(path))
      writeFileSync(path, randomBytes(32), { flag: 'wx', mode: 0o600 });
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', readFileSync(path), iv);
    cipher.setAAD(Buffer.from(id + name));
    return Buffer.concat([
      iv,
      cipher.update(bytes),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
  });
}
function load(p: Project, id: string, name: string) {
  const row = uploads(p, id).read(name);
  if (!row) return;
  const sealed = Buffer.from(row);
  try {
    const iv = sealed.subarray(0, 12);
    const cipher = createDecipheriv(
      'aes-256-gcm',
      readFileSync(join(p.vault, 'uploads.key')),
      iv
    );
    cipher.setAAD(Buffer.from(id + name));
    cipher.setAuthTag(sealed.subarray(-16));
    const bytes = Buffer.concat([
      cipher.update(sealed.subarray(12, -16)),
      cipher.final(),
    ]);
    const end = bytes.indexOf(0);
    const file = new File(
      [bytes.subarray(end + 1)],
      bytes.toString('utf8', 0, end)
    );
    return { file, revision: iv.toString('hex') };
  } catch {
    throw new SetupError('Cannot unlock the saved file. Choose it again.');
  }
}
export function clearUploads(p: Project, view: View) {
  const id = scope(p, view);
  if (p.vault && id) uploads(p, id).remove();
}
export function attachmentInfo(p: Project, view: View) {
  const name = slot(view);
  if (!p.vault || !name) return {};
  try {
    const saved = load(p, scope(p, view), name);
    return saved
      ? { attachment: { name: saved.file.name, revision: saved.revision } }
      : {};
  } catch {
    return {
      uploadError:
        'Cannot unlock the saved file. Choose it again or check signing folder permissions.',
    };
  }
}
export async function updateAttachment(p: Project, view: View, data: FormData) {
  const name = slot(view);
  if (!name || !p.vault) return;
  const id = scope(p, view);
  if (removing(data, name)) return uploads(p, id).remove(name);
  const next = data.get(name);
  if (next instanceof File && (next.size || next.name)) {
    validate(next, name);
    store(
      p,
      id,
      name,
      Buffer.concat([
        Buffer.from(next.name + '\0'),
        Buffer.from(await next.arrayBuffer()),
      ])
    );
  } else if (data.has('_attachment')) {
    const saved = load(p, id, name);
    if (!saved || field(data, '_attachment') !== saved.revision)
      throw new SetupError(
        'The attachment changed. Review the current file before continuing.'
      );
    data.set(name, saved.file);
  }
}

function removing(data: FormData, name: string) {
  return (
    data.has('_removeFile') ||
    (name === 'cert' && data.has('sign') && field(data, 'sign') !== 'upload')
  );
}
