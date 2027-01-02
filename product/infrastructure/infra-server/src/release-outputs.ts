export type DataOutcome = 'applied' | 'superseded';

const WEB_DEPLOY_EPOCH = 1_000_000_000_000;

export function webDeploySequence(raw: string | undefined): number {
  const run = Number(raw);
  if (
    !/^[1-9][0-9]*$/.test(raw ?? '') ||
    !Number.isSafeInteger(run) ||
    run >= WEB_DEPLOY_EPOCH
  )
    throw new Error(
      'Expected a positive Deploy Web run number within the current release epoch'
    );
  return WEB_DEPLOY_EPOCH + run;
}

export function dataOutputLines(
  outcome: DataOutcome,
  sequence: number
): readonly string[] {
  return [`data=${outcome}`, `sequence=${String(sequence)}`];
}

export type ReleaseDataPorts = {
  readonly claim: (sequence: number) => Promise<'claimed' | 'superseded'>;
  readonly migrate: () => Promise<void>;
  readonly publishPolicy: () => Promise<void>;
};

export async function writeReleaseData(
  ports: ReleaseDataPorts,
  sequence: number
): Promise<DataOutcome> {
  if ((await ports.claim(sequence)) === 'superseded') return 'superseded';
  await ports.migrate();
  await ports.publishPolicy();
  return 'applied';
}
