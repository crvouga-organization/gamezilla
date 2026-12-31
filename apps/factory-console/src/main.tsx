import '@platform/factory-console-harness/styles.css';
import { mountFactoryConsole } from '@platform/factory-console-harness/mount';

const root = document.getElementById('root');
if (root === null) throw new Error('The page has no #root element.');
mountFactoryConsole(root);
