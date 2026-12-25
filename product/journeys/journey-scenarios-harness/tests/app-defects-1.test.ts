import { APP_DEFECTS } from './app-defects';
import { defectsAreCaught } from './defect-checks';

defectsAreCaught(APP_DEFECTS.filter((_, index) => index % 2 === 1));
