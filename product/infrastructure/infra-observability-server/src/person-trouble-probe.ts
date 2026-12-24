import { writeTelemetryDocument } from '@platform/observability-archive-shared/telemetry-archive';
import {
  type ArchiveReadOptions,
  ArchiveTraceStore,
} from '@platform/observability-cli-shared/archive-traces';
import { PROBE_ENVIRONMENT } from '@platform/observability-shared/deployment-environment';
import { parseLocalClock } from '@platform/observability-shared/local-clock';
import { normalizePersonName } from '@platform/observability-shared/person-name';
import { findPersonTrouble } from '@platform/observability-shared/person-trouble';
import type { PersonPlant } from './person-trouble-document';
import { personTroubleDocument } from './person-trouble-document';

export type PersonProbeArchive = Pick<ArchiveReadOptions, 'store'>;

export type PersonRead = {
  readonly at: string;
  readonly name: string;
  readonly nowMs: number;
  readonly place: string;
  readonly userId: string;
};

export type PersonReadResult = {
  readonly code: 0 | 1 | 2;
  readonly sawTrouble: boolean;
  readonly text: string;
};

export async function plantPersonTrouble(
  archive: PersonProbeArchive,
  plant: PersonPlant
): Promise<boolean> {
  const instantMs = parseLocalClock(plant.at, plant.nowMs)?.instantMs;
  try {
    await writeTelemetryDocument(archive.store, {
      environment: PROBE_ENVIRONMENT,
      signal: 'traces',
      atMs: Math.min(instantMs ?? plant.nowMs, plant.nowMs),
      id: plant.crashTraceId,
      body: new TextEncoder().encode(
        JSON.stringify(personTroubleDocument(plant))
      ),
    });
    return true;
  } catch {
    return false;
  }
}

export async function readPersonTrouble(
  archive: PersonProbeArchive,
  question: PersonRead
): Promise<PersonReadResult> {
  const store = new ArchiveTraceStore({
    store: archive.store,
    environment: PROBE_ENVIRONMENT,
    now: () => question.nowMs,
  });
  const wanted = normalizePersonName(question.name);
  const report = await findPersonTrouble(
    store,
    {
      async resolvePeople(name) {
        return normalizePersonName(name) === wanted
          ? [{ userId: question.userId, matchedAs: 'name' }]
          : [];
      },
    },
    {
      name: question.name,
      at: question.at,
      place: question.place,
      nowMs: question.nowMs,
    }
  );
  return {
    code: report.code,
    sawTrouble: report.sawTrouble,
    text: report.text,
  };
}
