import {encode} from '../../renderer/ui/markup.mjs';
import {questMeters} from '../quests/progress.mjs';

const panel=document.querySelector('#player-quests');
const list=panel.querySelector('.hub-quest-list');
const count=panel.querySelector('.hub-quest-count');
let rendered='';

export function paintQuests(quests) {
  const next=JSON.stringify(quests);
  if(rendered===next) return;
  rendered=next;
  const previous=new Map([...list.children].map(card=>[card.dataset.publicQuest,card.open]));
  const scroll=list.scrollTop;
  const focused=document.activeElement?.closest?.('[data-public-quest]')?.dataset.publicQuest;
  count.textContent=String(quests.length);
  list.innerHTML=quests.map((quest,index)=>`<details data-public-quest="${encode(quest.id)}" ${(previous.get(quest.id) ?? index===0)?'open':''}>
    <summary><span>${encode(quest.title)}</span><strong>${quest.progress.percent}%</strong></summary>
    <div class="hub-quest-detail">
      ${quest.description?`<p class="quest-copy">${encode(quest.description)}</p>`:''}
      ${questMeters(quest)}
      ${quest.tasks.length?`<ul>${quest.tasks.map(({description,done})=>`
        <li data-done="${done}"><span aria-hidden="true">${done?'✓':'○'}</span><span class="sr-only">${done?'Выполнено. ':'Открыто. '}</span><span>${encode(description)}</span></li>`).join('')}</ul>`:''}
    </div></details>`).join('');
  list.scrollTop=scroll;
  if(focused) [...list.children].find(card=>card.dataset.publicQuest===focused)?.querySelector('summary').focus({preventScroll:true});
}
