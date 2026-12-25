import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';

const THIS_DIR = dirname(fileURLToPath(import.meta.url));

export const SECRETS_PKG_ROOT = resolve(THIS_DIR, '..');

export const REPO_ROOT = findWorkspaceRoot(SECRETS_PKG_ROOT);
