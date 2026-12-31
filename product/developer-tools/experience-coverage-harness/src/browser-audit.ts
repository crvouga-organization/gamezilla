import { auditTree } from '@platform/a11y-shared/audit';
import { collectUxStructure } from './ux-probe';

Object.defineProperty(window, '__uiQualityAuditTree__', { value: auditTree });
Object.defineProperty(window, '__uiQualityStructure__', {
  value: collectUxStructure,
});
