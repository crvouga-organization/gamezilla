import { expect } from 'bun:test';
import {
  legalDocumentName,
  legalDocumentText,
  openLegalDocument,
} from '@product/app-shell-harness/legal-documents';
import { Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';

When(
  '{actor} opens the {string} from About in Settings',
  async (w, actor: Actor, name: string) => {
    await w.s.apply(openLegalDocument, actor, legalDocumentName(name));
  }
);

Then('{actor} can read the {string}', async (w, actor: Actor, name: string) => {
  const text = await w.s.read(
    legalDocumentText,
    actor,
    legalDocumentName(name)
  );
  expect(text).toContain(
    name === 'Privacy Policy'
      ? 'Information we use'
      : 'Paid subscription and cancellation'
  );
  expect(text).toContain(
    name === 'Privacy Policy'
      ? 'Effective December 29, 2026'
      : 'Effective December 20, 2026'
  );
  expect(text).toContain('Contact');
});
