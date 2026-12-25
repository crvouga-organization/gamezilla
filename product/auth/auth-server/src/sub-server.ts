import { defineSubServer } from '@product/app-module-shared/server';
import { AUTH_TELEMETRY } from '@product/auth-shared/telemetry';

export const AUTH_SERVER = defineSubServer({
  name: 'auth',
  telemetryEvents: AUTH_TELEMETRY,
});
