import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import sql from '@platform/sql-shared/sql';
import { decodeAttemptHistory } from '@product/game-puzzle-shared/attempt-types';
import { contentClient } from './content-actions';
import { playOnDevice } from './content-game-reads';
import type { ContentHarness } from './content-system';

async function checkDevice(s: ContentHarness, id: string): Promise<void> {
  const client = contentClient(s, id);
  const drafts = await client.db.query(
    sql<{
      id: string;
      owner_id: string;
    }>`SELECT id, owner_id FROM puzzle_content_drafts WHERE deleted_at IS NULL`
  );
  const { attempts, positions, completions } = await playOnDevice(s, id);
  for (const rows of [drafts, attempts, positions, completions]) {
    const other = rows.find((row) => row.owner_id !== client.actorId);
    if (other)
      throw new BrokenContract(
        'A device received someone else’s private puzzle data',
        JSON.stringify({ device: id, row: other.id })
      );
  }
  for (const position of positions) {
    if (decodeAttemptHistory(position.history) === null)
      throw new BrokenContract(
        'A saved position cannot be reopened',
        JSON.stringify({ device: id, position: position.id })
      );
  }
  const playtests = new Set(
    attempts.filter((a) => a.mode === 'playtest').map((a) => a.id)
  );
  const ordinary = completions.find((c) => playtests.has(c.attempt_id));
  if (ordinary)
    throw new BrokenContract(
      'A playtest earned ordinary progress',
      JSON.stringify({ device: id, attempt: ordinary.attempt_id })
    );
}

async function checkPrivateContent(s: ContentHarness): Promise<void> {
  await Promise.all([...s.clients.keys()].map((id) => checkDevice(s, id)));
}

export const PRIVATE_CONTENT: SystemInvariant<ContentHarness> = {
  id: 'puzzle.kept-work-is-private-and-readable',
  contract:
    'Each device keeps only its owner’s drafts and play records, saved positions can be reopened, and playtests earn no ordinary progress.',
  basis:
    'product/puzzles/specs/keep-attempts.feature, product/puzzles/specs/author-drafts.feature and product/puzzles/specs/playtest-drafts.feature',
  evidence:
    'the device identity and its synced draft, attempt, position and completion rows',
  domain: 'persistence',
  scope: 'every local puzzle library, including offline devices',
  guarantee: 'safety',
  timing: 'step',
  severity: 'critical',
  trust: 'proven',
  needs: [],
  check: ({ surface }) => checkPrivateContent(surface),
};
