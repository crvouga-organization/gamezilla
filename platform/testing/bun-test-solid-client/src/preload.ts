import './register';
import { afterEach } from 'bun:test';

await import('@platform/test-page-client/component-page');
const { cleanup } = await import('@solidjs/testing-library');

afterEach(() => {
  cleanup();
});
