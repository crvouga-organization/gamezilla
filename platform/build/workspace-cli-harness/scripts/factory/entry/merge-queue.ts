#!/usr/bin/env bun
import { mergeQueueProgram } from '@platform/factory-server/merge-queue-program';
import { factoryConfig } from '../config';

await mergeQueueProgram(factoryConfig);
