import { observeSyncNow } from '../src/span';

const told = [observeSyncNow('hash', () => 'merged')];
try {
  observeSyncNow('hash', () => {
    throw new Error('the work failed');
  });
} catch (error) {
  told.push(String(error));
}
process.stdout.write(JSON.stringify(told));
