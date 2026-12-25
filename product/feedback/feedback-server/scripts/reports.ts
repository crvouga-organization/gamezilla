// @io-wall-ok process
import { resolve } from 'node:path';
import { createNodeFsObjectStore } from '@platform/object-store-node-fs-server/impl-node-fs';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';
import { readUtf8 } from '@platform/object-store-shared/helpers';
import { bugReportTitle } from '@product/feedback-shared/bug-report';
import { isRecord } from '../src/json-records';

const store = createNodeFsObjectStore({
  rootDir: resolve(import.meta.dirname, '../../../../.feedback'),
  layout: 'tree',
  fs: wallNodeFs(),
});

type StoredReport = {
  readonly id: string;
  readonly description: string;
  readonly createdAt: string;
  readonly screenshots: readonly unknown[];
};

function storedReport(value: unknown): StoredReport | null {
  if (!isRecord(value)) return null;
  const id = value['id'];
  const description = value['description'];
  const createdAt = value['createdAt'];
  const screenshots = value['screenshots'];
  if (
    typeof id !== 'string' ||
    typeof description !== 'string' ||
    typeof createdAt !== 'string' ||
    !Array.isArray(screenshots)
  )
    return null;
  return { id, description, createdAt, screenshots };
}

async function read(key: string): Promise<unknown> {
  const text = await readUtf8(store, key);
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return null;
  }
}

const [command, id = ''] = process.argv.slice(2);
if (command === '--list') {
  const keys = (await store.listKeys('reports/')).filter((key) =>
    key.endsWith('/report.json')
  );
  for (const key of keys) {
    const report = storedReport(await read(key));
    if (!report) {
      console.error(`Unreadable bug report: .feedback/${key}`);
      continue;
    }
    process.stdout.write(
      `${JSON.stringify({
        id: report.id,
        title: bugReportTitle(report.description),
        createdAt: report.createdAt,
        screenshots: report.screenshots.length,
        path: `.feedback/${key.replace('report.json', 'report.md')}`,
      })}\n`
    );
  }
} else if (command === '--inspect') {
  if (!/^[a-zA-Z0-9-]{1,100}$/.test(id))
    throw new Error('Supply a bug report id from bun feedback --list');
  const report = await read(`reports/${id}/report.json`);
  if (!isRecord(report)) throw new Error('Bug report not found');
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
  throw new Error('Usage: bun feedback --list | --inspect <id>');
}
