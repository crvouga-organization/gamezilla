import type {
  FullResult,
  Reporter,
  TestCase,
  TestResult,
} from '@playwright/test/reporter';
import { LAYOUT_STABILITY_ANNOTATION } from './layout-stability-annotation';

export default class LayoutStabilityReporter implements Reporter {
  private readonly unmeasured: string[] = [];

  onTestEnd(test: TestCase, result: TestResult): void {
    if (result.status !== 'passed') return;
    const measured = result.annotations.some(
      (annotation) => annotation.type === LAYOUT_STABILITY_ANNOTATION
    );
    if (!measured) this.unmeasured.push(test.titlePath().join(' > '));
  }

  onEnd(result: FullResult): Promise<{ status: FullResult['status'] }> {
    return new Promise<{ status: FullResult['status'] }>((resolve) => {
      if (this.unmeasured.length === 0) {
        resolve({ status: result.status });
        return;
      }
      console.error(
        `Tests passed without measuring layout stability:\n  ${this.unmeasured.join('\n  ')}`
      );
      resolve({ status: 'failed' });
    });
  }

  printsToStdio(): boolean {
    return false;
  }
}
