import { AUTH_TELEMETRY } from '@product/auth-shared/telemetry';
import { defineSubServer } from '@product/app-module-shared/server';

export const AUTH_SERVER = defineSubServer({
  name: 'auth',
  telemetryEvents: AUTH_TELEMETRY,
});
