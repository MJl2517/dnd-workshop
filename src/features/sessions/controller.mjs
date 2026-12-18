import { $, encode } from '../../renderer/ui/markup.mjs';
import { levels } from '../campaigns/context.mjs';
import { today } from './statistics.mjs';
import { sessionPanel, statsPanel } from './view.mjs';

const sessionTitles = {
  edit: 'Изменить запись', complete: 'Отметить сессию проведённой',
  plan: 'Запланировать сессию', done: 'Записать проведённую сессию'
};

function sessionFields(item, date, currentDate, status) {
  return `<label for="session-name">Название сессии</label><input id="session-name" name="title" maxlength="90" value="${encode(item?.title ?? '')}" required>
    <label for="session-date">Дата</label><input type="date" id="session-date" name="date" value="${date}" ${status === 'done' ? `max="${currentDate}"` : ''} required>
    ${status === 'done' ? `<fieldset class="duration-fields">
      <label>Подготовка, мин <input type="number" name="prep" min="0" max="10080" step="1" value="${item?.prep ?? ''}"></label>
      <label>Игра, мин <input type="number" name="play" min="0" max="10080" step="1" value="${item?.play ?? ''}"></label>
    </fieldset><p class="caption">Вручную укажите только минуты, которые не попали в таймер. Неизвестное время можно оставить пустым.</p>` : ''}`;
}

export function setupSessions({ view, getState, getCampaign, getProfile, change, render, entry, isBusy, getTiming }) {
  let statsLevel = 'all';
  const renderStats = () => statsPanel(getState(), statsLevel, getTiming());

  view.addEventListener('click', event => {
    const button = event.target.closest('[data-entry]');
    if (!button || isBusy()) return;
    const campaign = getCampaign();
    if (!campaign) return;

    const { entry: mode, entryId } = button.dataset;
    const currentDate = today();
    const item = entryId ? getProfile().sessions.find(record => record.id === entryId) : null;
    if(mode==='remove'&&item) return entry.open({
      title:'Удалить сессию?',context:item.title,caption:'Удалить',danger:true,
      fields:'<p>Запись исчезнет из журнала и хроники. События останутся в разделе «Без сессии».</p>',
      submit:()=>change({type:'remove-chronicle',campaignId:campaign.id,kind:'session',id:item.id},()=>{
        entry.close();render('#sessions-title');
      })
    });
    const status = mode === 'edit' ? item.status : mode === 'plan' ? 'plan' : 'done';
    const date = mode === 'complete' && item.date > currentDate ? currentDate : item?.date ?? currentDate;
    entry.open({
      title: sessionTitles[mode], context: campaign.name,
      fields: sessionFields(item, date, currentDate, status), caption: 'Сохранить сессию',
      submit: fields => {
        const minutes = key => fields.get(key) ? Number(fields.get(key)) : null;
        change({
          type: 'save-session', id: item?.id ?? null, status,
          title: fields.get('title'), date: fields.get('date'), prep: minutes('prep'), play: minutes('play')
        }, () => {
          entry.close();
          render('#sessions-title');
        });
      }
    });
  });

  view.addEventListener('change', event => {
    if (event.target.id !== 'stats-scope') return;
    statsLevel = event.target.value;
    $('#stats').outerHTML = renderStats();
    $('#stats-scope').focus({ preventScroll: true });
  });

  return {
    renderStats,
    renderJournal: () => sessionPanel(getCampaign(), getProfile()),
    followContext() {
      statsLevel = [...levels].reverse().find(level => getState().context[level]) ?? 'all';
    }
  };
}
