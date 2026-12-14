import { PRODUCT } from '@libs/product-identity-shared-ts/product-identity';

const repo = PRODUCT.external.sourceRepository;
const actionsUrl = 'https://github.com/' + repo + '/actions';
export default () => ({
  agent: { inputs: {} },
  title: 'GitHub Actions',
  async execute() {
    return {
      done: true,
      data: { url: actionsUrl },
    };
  },
});
