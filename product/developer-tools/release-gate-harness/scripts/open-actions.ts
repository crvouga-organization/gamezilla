import { PRODUCT } from '@product/product-identity-shared/product-identity';

const repo = PRODUCT.external.sourceRepository;
const actionsUrl = 'https://github.com/' + repo + '/actions';
export default () => ({
  agent: { inputs: {} },
  title: 'GitHub Actions',
  view: () => ({ task: 'workflows', repo, finished: false }) as const,
  async submit() {
    return {
      done: true,
      data: { url: actionsUrl },
      content: { task: 'workflows', repo, finished: true } as const,
    };
  },
});
