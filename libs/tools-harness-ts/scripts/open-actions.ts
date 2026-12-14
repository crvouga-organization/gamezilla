import { PRODUCT } from '@libs/product-identity-shared-ts/product-identity';
import { escape } from '@pkgs/os-server-ts/tool-form';

const repo = PRODUCT.external.sourceRepository;
const actionsUrl = 'https://github.com/' + escape(repo) + '/actions';
export default () => ({
  agent: { inputs: {} },
  title: 'GitHub Actions',
  view: () =>
    '<p><a href="' +
    actionsUrl +
    '" target="_blank">Open ' +
    escape(repo) +
    ' workflows</a></p><button>Finish</button>',
  async submit() {
    return {
      done: true,
      data: { url: actionsUrl },
      html: '<a href="' + actionsUrl + '">GitHub Actions</a>',
    };
  },
});
