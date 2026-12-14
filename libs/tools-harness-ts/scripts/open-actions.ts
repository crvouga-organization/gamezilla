#!/usr/bin/env bun
import { serveSetup } from '@pkgs/os-server-ts/setup-web';
import { reports } from './tool-reports';

await serveSetup(reports.actions());
