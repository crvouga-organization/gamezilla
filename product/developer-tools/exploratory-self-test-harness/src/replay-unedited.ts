import { join } from 'node:path';
import { playReplays } from '@libs/scenario-player-harness-ts/play-replays';
import type { Detection } from './detection-request';
import type { Mutant } from './mutant';
import { fileNameOf } from './mutant';

export type Doubt = {
  readonly happensAnyway: boolean;
  readonly why: string;
};

export async function doubtAbout(
  mutant: Mutant,
  { artifact, fingerprint }: Detection,
  folder: string
): Promise<Doubt | null> {
  try {
    const [replayed] = await playReplays(
      [{ key: mutant.id, replay: artifact, fidelity: null }],
      join(folder, 'without-the-edit', `${fileNameOf(mutant)}.${fingerprint}`)
    );
    if (replayed?.verdict === 'passes') return null;
    return {
      happensAnyway: replayed?.verdict === 'fails-as-recorded',
      why: `without the edit the recording ${replayed?.verdict ?? 'was not played'}: ${replayed?.detail ?? ''}`,
    };
  } catch (error) {
    return {
      happensAnyway: false,
      why: `without the edit the recording could not be played: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
