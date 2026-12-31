#!/usr/bin/env bun
// @io-wall-ok process
import { workProgram } from '@platform/factory-server/work-program';
import { factoryConfig } from '../config';

await workProgram(factoryConfig, process.argv.slice(2));
