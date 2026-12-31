#!/usr/bin/env bun
// @io-wall-ok process
import { publishProgram } from '@platform/factory-server/publish-program';
import { factoryConfig } from '../config';

await publishProgram(factoryConfig, process.argv[2]);
