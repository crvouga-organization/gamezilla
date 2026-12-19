import {decodeQuoridor,encodeQuoridor,playQuoridor} from '@libs/quoridor-shared-ts/quoridor';
import {QUORIDOR_SIDES} from '@libs/quoridor-shared-ts/quoridor-rules';
import {trialStart} from '@libs/quoridor-shared-ts/quoridor-training';
import {t} from '@lingui/core/macro';
import type {GameStudyProps} from '@pkgs/turn-game-shared-ts/game-presentation';
import {Action} from '@pkgs/ui-semantic-client-ts/semantic-action';
import {Narrative} from '@pkgs/ui-semantic-client-ts/semantic-content';
import {Section} from '@pkgs/ui-semantic-client-ts/semantic-section';
import {createMemo,createSignal,Show} from 'solid-js';
import {QuoridorBoard} from './quoridor-board';
import {quoridorCompanion} from './quoridor-review';

function practicePosition(position?:string){
 const game = position ? decodeQuoridor(position) : trialStart('classic','finish');
 return encodeQuoridor(game.winner === null ? game : trialStart(game.mode,'finish'));
}

export function QuoridorStudy(props:GameStudyProps){
 const [index,setIndex] = createSignal(0);
 const [attempt,setAttempt] = createSignal('');
 const [hint,setHint] = createSignal(false);
 const line = () => props.exercises?.[index()];
 const start = createMemo(()=>line()?.position ?? practicePosition(props.position));
 const game = createMemo(()=>decodeQuoridor(start()));
 const suggestion = createMemo(()=>quoridorCompanion.suggest(start()));
 const answer = () => line()?.actions[0] ?? suggestion()?.action;
 const solved = () => attempt() !== '' && attempt()===answer();
 const position = createMemo(()=>{
   const next = solved() ? playQuoridor(game(),attempt()) : null;
   return next ? encodeQuoridor(next) : start();
 });
 const reset = (next:number) => {
   setAttempt('');
   setHint(false);
   setIndex(next);
 };
 const status = () => {
   if(solved()) return line()?.explanation ?? t`You found the suggested move.`;
   if(hint()) return t`Try ${answer()}.`;
   if(attempt()) return t`You played ${attempt()}. Try another move or compare routes.`;
   return t`Find the recommended move from this position.`;
 };
 return <Section purpose="pair">
  <Narrative purpose="distance">{line()?.title ?? t`Practice a position`}</Narrative>
  <Narrative purpose="distance">{status()}</Narrative>
  <QuoridorBoard position={position()} interactive={!solved()} orientation={QUORIDOR_SIDES[game().turn] ?? 'white'} setup={null} hand={null} committed={[]} commitment={null} sound testId="study-board" onAction={setAttempt}/>
  <Show when={!solved()}><Action scope="item" purpose="support" label={t`Show hint`} run={()=>setHint(true)}/></Show>
  <Action scope="item" purpose="alternative" label={t`Try again`} run={()=>reset(index())}/>
  <Show when={(props.exercises?.length ?? 0)>1}><Action scope="item" purpose="support" label={t`Next position`} run={()=>reset((index()+1)%(props.exercises?.length ?? 1))}/></Show>
  <Action scope="item" purpose="support" label={t`Back to replay`} run={props.onExit}/>
 </Section>
}
