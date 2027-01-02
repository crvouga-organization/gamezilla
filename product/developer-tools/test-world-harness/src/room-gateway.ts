import type { Clock } from '@platform/clock-shared/types';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SecretStore } from '@platform/secret-store-shared/interface';
import type { AuthProviderModule } from '@platform/sign-in-shared/auth-provider-module';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { isUuid } from '@platform/uuid-shared/uuid';
import {
  composeApplyRoomSeedGrant,
  composeRoomAdmitted,
  composeRoomGrants,
  composeRoomSeedGrant,
} from '@product/app-module-shared/compose-server';
import {
  HARNESS_AUTH_SECRET,
  HARNESS_SERVER_URL,
} from '@product/app-module-shared/harness-constants';
import { admissionDb } from '@product/app-root-server/admission-db';
import { API_PATH_PREFIX } from '@product/app-root-shared/auth-provider';
import { ApiSecretName } from '@product/app-root-shared/secret-names';
import { ANON_ID_HEADER, appAuth } from '@product/auth-shared/auth-context';
import { SessionAuth } from '@product/auth-shared/session-middleware';
import { PRODUCT } from '@product/product-identity-shared/product-identity';
import type {
  HarnessComposition,
  HarnessRoomGateway,
  ResolvedHarnessRoomActor,
} from './composition';
import type { HarnessSql } from './sql-types';

async function openGatewaySessionAuth(args: {
  readonly auth: AuthProviderModule;
  readonly secrets: SecretStore;
  readonly serverSql: HarnessSql;
  readonly clock: Clock;
  readonly createId: CreateId;
}): Promise<SessionAuth> {
  const provider = await args.auth.create({
    readSecret: async (name) => {
      const value = (await args.secrets.getOptional(name))?.readSecretValue();
      const trimmed = typeof value === 'string' ? value.trim() : '';
      return trimmed.length > 0 ? trimmed : null;
    },
    isProduction: false,
    apiOrigin: HARNESS_SERVER_URL,
    apiPathPrefix: API_PATH_PREFIX,
    clientOrigins: [HARNESS_SERVER_URL],
    clientSchemes: [PRODUCT.external.deepLinkScheme],
    clock: args.clock,
    createId: args.createId,
    http: {
      fetch: () =>
        Promise.reject(
          new Error('room gateway auth verification does not make HTTP calls')
        ),
    },
    getSql: () => args.serverSql.sqlClient,
    onUserChanged: () => Promise.resolve(() => Promise.resolve(undefined)),
    onProviderTokenReleased: () => Promise.resolve(undefined),
  });
  return new SessionAuth(provider.server, {
    clock: args.clock,
    createId: args.createId,
  });
}

async function tryResolveAccountId(args: {
  readonly anonId: string;
  readonly bearer: string | null;
  readonly serverSql: HarnessSql;
  readonly getSessionAuth: () => Promise<SessionAuth>;
}): Promise<string | null> {
  try {
    const sessionAuth = await args.getSessionAuth();
    const headers = new Headers({ [ANON_ID_HEADER]: args.anonId });
    if (args.bearer !== null)
      headers.set('Authorization', `Bearer ${args.bearer}`);
    const claims = await sessionAuth.resolveAuthContext(
      args.serverSql.sqlClient,
      new Request(`${HARNESS_SERVER_URL}/api/room`, { headers })
    );
    return appAuth(claims)?.accountId ?? null;
  } catch {
    return null;
  }
}

async function resolveGatewayActor(args: {
  readonly token: string | null;
  readonly deviceId: string;
  readonly serverSql: HarnessSql;
  readonly createId: CreateId;
  readonly getSessionAuth: () => Promise<SessionAuth>;
}): Promise<ResolvedHarnessRoomActor> {
  const anonTrimmed = args.deviceId.trim();
  const anonId = anonTrimmed.length > 0 ? anonTrimmed : null;
  const bearerTrimmed = args.token?.trim() ?? '';
  const bearer = bearerTrimmed.length > 0 ? bearerTrimmed : null;
  if (anonId !== null && isUuid(anonId)) {
    const accountId = await tryResolveAccountId({
      anonId,
      bearer,
      serverSql: args.serverSql,
      getSessionAuth: args.getSessionAuth,
    });
    if (accountId !== null) {
      return {
        memberId: accountId,
        deviceId: anonId,
        accountId,
        sessionUnrecognised: false,
      };
    }
  }
  const deviceId = anonId ?? args.createId();
  return {
    memberId: deviceId,
    deviceId,
    accountId: null,
    sessionUnrecognised: bearer !== null,
  };
}

async function readGrantSecret(secrets?: SecretStore): Promise<string> {
  const value = (
    await secrets?.getOptional(ApiSecretName.authSecret)
  )?.readSecretValue();
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed.length > 0 ? trimmed : HARNESS_AUTH_SECRET;
}

export function harnessRoomGateway(args: {
  readonly composition: HarnessComposition;
  readonly serverSql: HarnessSql;
  readonly clock: Clock;
  readonly rooms: RoomServicePort;
  readonly createId?: CreateId;
  readonly auth?: AuthProviderModule;
  readonly secrets?: SecretStore;
}): HarnessRoomGateway {
  let grants: ReturnType<typeof composeRoomGrants> | null = null;
  let admitted: ReturnType<typeof composeRoomAdmitted> | null = null;
  let seedGrant: ReturnType<typeof composeRoomSeedGrant> | null = null;
  let applySeedGrant: ReturnType<typeof composeApplyRoomSeedGrant> | null =
    null;
  let sessionAuthPromise: Promise<SessionAuth> | null = null;
  const { auth, secrets, createId } = args;
  const subServers = () =>
    args.composition.servers({ billing: null, rooms: args.rooms });
  const resolveActor: HarnessRoomGateway['resolveActor'] =
    auth !== undefined && secrets !== undefined && createId !== undefined
      ? ({ token, deviceId }) =>
          resolveGatewayActor({
            token,
            deviceId,
            serverSql: args.serverSql,
            createId,
            getSessionAuth: () => {
              sessionAuthPromise ??= openGatewaySessionAuth({
                auth,
                secrets,
                serverSql: args.serverSql,
                clock: args.clock,
                createId,
              });
              return sessionAuthPromise;
            },
          })
      : undefined;
  return {
    roomGrants: ({ topic, actor }) => {
      grants ??= composeRoomGrants(subServers());
      return grants({
        db: admissionDb(args.serverSql.sqlClient),
        topic,
        actor,
        nowMs: args.clock.now(),
      });
    },
    roomAdmitted: ({ topic, actor, grants: admittedWith }) => {
      admitted ??= composeRoomAdmitted(subServers());
      return admitted({
        db: admissionDb(args.serverSql.sqlClient),
        topic,
        actor,
        grants: admittedWith,
        nowMs: args.clock.now(),
      });
    },
    roomSeedGrant: async ({ topic, actor }) => {
      seedGrant ??= composeRoomSeedGrant(subServers());
      return seedGrant({
        db: admissionDb(args.serverSql.sqlClient),
        topic,
        actor,
        nowMs: args.clock.now(),
        secret: await readGrantSecret(secrets),
      });
    },
    applyRoomSeedGrant: async ({ topic, actor, grant, server }) => {
      applySeedGrant ??= composeApplyRoomSeedGrant(subServers());
      return applySeedGrant({
        topic,
        actor,
        grant,
        secret: await readGrantSecret(secrets),
        nowMs: args.clock.now(),
        server,
      });
    },
    ...(resolveActor === undefined ? {} : { resolveActor }),
  };
}
