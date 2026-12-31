#!/usr/bin/env bun
// @io-wall-ok process
import { controlProgram } from '@platform/factory-server/control-program';
import { factoryConfig } from '../config';

const code = await controlProgram(factoryConfig, process.argv.slice(2));
if (code !== undefined) process.exit(code);
