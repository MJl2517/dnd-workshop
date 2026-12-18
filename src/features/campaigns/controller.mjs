import { $ } from '../../renderer/ui/markup.mjs';
import { selection, systemLabel } from './context.mjs';
import { campaignPanel, workspace } from './view.mjs';

const blankDraft = () => ({ name: '', detail: '' });

export function setupCampaigns({ view, getState, change, render, entry, isBusy, onContextChanged }) {
  let draft = blankDraft();

  function contextChanged(previousSetting, focus, top = false) {
    if (previousSetting !== getState().context.setting) draft = blankDraft();
    onContextChanged();
    if (top) window.scrollTo(0, 0);
    render(focus);
  }

  function selectContext(level, id, top = false) {
    const previousSetting = getState().context.setting;
    change({ type: 'select', level, id }, () => contextChanged(previousSetting, `#${level}-select`, top));
  }

  function openCreate(level) {
    if (level === 'campaign') {
      $('#campaign-name')?.focus();
      return;
    }

    const { system } = selection(getState());
    const isSystem = level === 'system';
    if (!isSystem && !system) return;
    const previousSetting = getState().context.setting;
    entry.open({
      title: isSystem ? 'Новая система' : 'Новый сеттинг',
      context: isSystem ? 'Добавьте игровую систему.' : systemLabel(system),
      fields: `<label for="entry-name">Название</label><input id="entry-name" name="name" maxlength="90" required>
        <label for="entry-detail">${isSystem ? 'Редакция' : 'Общие сведения о сеттинге'}</label>
        ${isSystem
          ? '<input id="entry-detail" name="detail" maxlength="48" placeholder="Например, 2-я редакция">'
          : '<textarea id="entry-detail" name="detail" rows="3" maxlength="500" placeholder="Сведения, общие для всех кампаний мира"></textarea>'}`,
      caption: isSystem ? 'Создать систему' : 'Создать сеттинг',
      submit: fields => change({
        type: 'create', level, parent: isSystem ? null : system.id,
        name: fields.get('name'), detail: fields.get('detail')
      }, () => {
        entry.close();
        contextChanged(previousSetting, `#${level}-select`);
      })
    });
  }

  view.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || isBusy()) return;
    const { create, pick, favorite } = button.dataset;
    const level=button.dataset.contextDelete;
    if(level) {
      const current=selection(getState());
      const item=current[level];
      const message={
        campaign:'Исчезнут группа, записи и материалы кампании, бои, статистика, игроки комнаты и их заметки. Общие материалы сеттинга сохранятся. Ссылки на удалённые материалы в картах будут сняты.',
        setting:'Исчезнут общие карты, NPC, существа, правила и изображения сеттинга. Сначала удалите его кампании.',
        system:'Удалить можно только систему без сеттингов.'
      };
      entry.open({title:{campaign:'Удалить кампанию?',setting:'Удалить сеттинг?',system:'Удалить систему?'}[level],
        context:item.name,caption:'Удалить',danger:true,
        fields:`<p>${message[level]}</p><label><input type="checkbox" required> Подтверждаю удаление без возможности отмены</label>`,
        submit:()=>change({type:'remove-context',level,id:item.id},()=>{
          entry.close();draft=blankDraft();contextChanged(current.setting?.id,'#'+level+'-select');
        })});
    }
    if (create) openCreate(create);
    if (pick) selectContext('campaign', pick, true);
    if (favorite) change({ type: 'favorite', id: favorite }, () => render(`[data-favorite="${favorite}"]`));
  });

  view.addEventListener('change', event => {
    const level = event.target.dataset.context;
    if (level) selectContext(level, event.target.value || null);
  });
  view.addEventListener('input', event => {
    if (event.target.form?.id === 'campaign-form') draft[event.target.name] = event.target.value;
  });
  view.addEventListener('submit', event => {
    if (event.target.id !== 'campaign-form') return;
    event.preventDefault();
    const fields = new FormData(event.target);
    const parent = getState().context.setting;
    change({ type: 'create', level: 'campaign', parent, name: fields.get('name'), detail: fields.get('detail') }, () => {
      draft = blankDraft();
      contextChanged(parent, '#campaign-select', true);
    });
  });

  return {
    renderContext: () => workspace(getState()),
    renderCampaigns: () => campaignPanel(getState(), draft),
    openCampaign(id, { beforeRender, after, onError }) {
      const previousSetting = getState().context.setting;
      change({ type: 'select-campaign-path', id }, () => {
        beforeRender();
        contextChanged(previousSetting);
        after();
      }, onError);
    }
  };
}
