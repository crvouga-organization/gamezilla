import { expect, test } from 'bun:test';
import { captureProblems } from './spec-captures';

test('each captured value needs a corresponding read, including holes and local callbacks', () => {
  const issues = captureProblems(
    'words.ts',
    `
   Then('{actor} sees {actor}', (w, actor)=>look(w,actor));
   Given('{actor} has {int}',(w,...[who,,])=>start(w,who));
   function check(w, actor){return w.actor}
   Then('{actor} finishes', check);
   When('{actor} pays {int}', (w,who,amount)=>pay(w,{who,amount}));
   Then('Alice wins',()=>won());
 `
  );
  expect(issues.map((s) => s.split(' unused')[0])).toEqual([
    'words.ts:2',
    'words.ts:3',
    'words.ts:5',
  ]);
});
