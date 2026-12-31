#!/usr/bin/env bun
import { schedulerProgram } from '@platform/factory-server/scheduler-program';
import { factoryConfig } from '../config';

await schedulerProgram(factoryConfig);
