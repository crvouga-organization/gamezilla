import { readFileSync } from 'node:fs';
import { playAtRevision } from '../src/play-at-revision';
const record = JSON.parse(readFileSync('/tmp/r4426.json', 'utf8'));
const sha = process.argv[2] ?? '';
const folder = `/home/chris-vouga/.cache/bisect4426/${sha}`;
process.exitCode = await playAtRevision(sha, { key: 'bisect', replay: record.replay, fidelity: 'localhost', invariant: record.invariant }, folder);
