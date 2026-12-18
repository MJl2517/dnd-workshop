import { requestArt } from '../../renderer/ui/card-art.mjs';
import { $, encode, icon, ipcMessage } from '../../renderer/ui/markup.mjs';
import { catalogPage, drawPaging, pagingFields } from './catalog.mjs';
import { emptyLibrary } from './model.mjs';
import { knownTags } from '../../state/tags.mjs';
import { setupAudioPlayer } from './player.mjs';
import { playlistPickerFields, setupPlaylistPicker } from './playlist-picker.mjs';
import { setupTagPicker, tagPickerFields } from '../../renderer/ui/tag-picker.mjs';

export function setupAudio({ api, entry, view, updateNavigation, beforeOpen }) {
  const screen = $('#audio-library');
  const filter = $('#audio-filter');
  const tracks = $('#audio-tracks');
  tracks.insertAdjacentHTML('afterend', pagingFields('audio-catalog-pager'));
  const paging = $('#audio-catalog-pager');
  const playlists = $('#audio-playlists');
  const note = $('#audio-library-status');
  const showPlayer = $('#audio-show-player');
  const restore = $('#audio-restore');
  let library = { ...emptyLibrary(), covers: {} };
  let loaded = false;
  let busy = false;
  let draft;
  let trackPage = 0;
  const getTrack = id => library.tracks.find(track => track.id === id);
  const coverFor = track => track && (library.covers[track.id] ?? library.thumbnailUrls?.[track.id]);
  const coverMarkup = (url, className) => url ? `<img class="${className}" src="${encode(url)}" alt="">` :
    `<span class="${className} audio-thumb-empty" aria-hidden="true">${icon('music')}</span>`;

  const player = setupAudioPlayer({
    api, getTrack,
    savePreference(action) { api(action).catch(error => report(ipcMessage(error))); },
    onSelection(active, dockVisible) { showPlayer.hidden = restore.hidden = !active || dockVisible; }
  });

  function report(message = '', failed = false) {
    note.textContent = message;
    note.dataset.error = failed;
  }

  function renderTracks() {
    const current = catalogPage(library.tracks, filter.value, [], trackPage);
    trackPage = current.page;
    tracks.innerHTML = current.tracks.map(track => {
      const { id, title, tags, kind } = track;
      return `<article class="audio-track" data-audio-track="${encode(id)}">
        ${coverMarkup(coverFor(track), 'audio-thumb')}
        <div class="audio-track-info"><h3>${encode(title)}</h3>
          <p class="caption">${kind === 'youtube' ? 'YouTube' : encode(track.format.toUpperCase())}${tags.length ? ` · ${encode(tags.join(' · '))}` : ''}</p>
        </div>
        <div class="audio-track-actions">
          <button type="button" class="button" data-track-action="play">${icon('play')}Воспроизвести</button>
          <button type="button" class="button" data-track-action="edit">${icon('edit')}Изменить</button>
        </div>
      </article>`;
    }).join('') || `<p class="caption">${library.tracks.length ? 'Совпадений нет.' : 'Добавьте ссылку YouTube или локальный аудиофайл.'}</p>`;
    drawPaging(paging, current);
  }

  function renderPlaylists() {
    playlists.innerHTML = library.playlists.map(playlist => `<article class="audio-playlist" data-audio-playlist="${encode(playlist.id)}">
      <h3>${encode(playlist.name)}</h3>
      <div class="audio-track-actions">
        <button type="button" class="button" data-playlist-action="start" ${playlist.tracks.length ? '' : 'disabled'}>${icon('play')}С начала</button>
        <button type="button" class="button" data-playlist-action="edit">${icon('edit')}Изменить список</button>
      </div>
      ${playlist.tracks.length ? `<ol>${playlist.tracks.map((id, index) => {
        const track = getTrack(id);
        return track ? `<li><button type="button" class="plain" data-playlist-start="${index}" aria-label="Начать с трека ${encode(track.title)}">${encode(track.title)}</button></li>` : '';
      }).join('')}</ol>` : '<p class="caption">В плейлисте пока нет треков.</p>'}
    </article>`).join('') || '<p class="caption">Создайте список и добавьте в него треки.</p>';
  }

  function render() {
    renderTracks();
    renderPlaylists();
    player.refreshTitle();
  }

  async function mutate(action, message, close = false) {
    if (busy) return;
    busy = true;
    entry.clearError();
    report();
    try {
      const data = await api(action);
      if (!data) return;
      library = data;
      if (close) entry.close();
      if (player.currentId && !getTrack(player.currentId)) player.stop();
      render();
      report(message);
      return true;
    } catch (error) {
      const message = ipcMessage(error);
      if (!entry.reportError(message)) report(message, true);
    } finally { busy = false; }
  }

  function editTrack(track) {
    let tagPicker;
    entry.open({
      title: track ? 'Изменить трек' : 'Добавить ссылку YouTube',
      context: track ? (track.kind === 'youtube' ? 'YouTube' : 'Локальный аудиофайл') : 'Вставьте ссылку на отдельное видео.',
      trackLayout: true,
      fields: `<div class="track-editor">
        <section class="track-editor-art" aria-label="Обложка трека">
          <div id="audio-meta-preview">${coverMarkup(coverFor(track), 'track-cover')}</div>
          ${track ? `<div class="track-cover-actions">
            ${track.kind === 'youtube' ? '<button type="button" class="button" data-audio-edit="refresh-cover">Обновить обложку YouTube</button>' : ''}
            <button type="button" class="button" data-audio-edit="cover">${icon('cover')}Своя обложка…</button>
            <button type="button" class="button" data-audio-edit="generate">✦ Сгенерировать арт</button>
            <button type="button" class="button icon-button" data-audio-edit="clear-cover" aria-label="Убрать обложку"
              title="Убрать обложку" ${library.covers[track.id] ? '' : 'hidden'}>${icon('uncover')}</button>
          </div><p class="caption art-status" id="audio-cover-status" role="status"></p><span id="audio-edit-id" data-track="${encode(track.id)}" hidden></span>` : ''}
        </section>
        <div class="track-editor-fields">
          ${track ? '' : `<div class="track-editor-field">
            <label for="audio-youtube-url">Ссылка YouTube</label>
            <input id="audio-youtube-url" name="url" type="url" maxlength="2048" required autocomplete="off">
            <button type="button" class="button" data-audio-meta>${icon('link')}Получить название и миниатюру</button>
          </div>`}
          <div class="track-editor-field">
            <label for="audio-track-title">Название</label>
            <input id="audio-track-title" name="title" maxlength="130" value="${encode(track?.title ?? '')}" ${track ? 'required' : ''}>
          </div>
          ${tagPickerFields('audio-track-tags', 'Теги трека')}
        </div>
      </div>`,
      leadingAction: track ? `<button type="button" class="button track-delete" data-audio-edit="remove">${icon('trash')}Удалить трек…</button>` : '',
      caption: track ? 'Сохранить трек' : 'Добавить трек',
      submit: fields => {
        if (!tagPicker.confirm()) return;
        mutate({ type: track ? 'edit-track' : 'add-youtube', id: track?.id, ...Object.fromEntries(fields),
          tags: tagPicker.tags().join(', ') }, 'Трек сохранён.', true);
      }
    });
    tagPicker = setupTagPicker('audio-track-tags', knownTags(library.tracks), { initial: track?.tags, create: true });
  }

  function drawOrder(focusIndex) {
    const order = $('#audio-playlist-order');
    order.innerHTML = draft.tracks.map((id, index) => `<li data-order-index="${index}">
      <span>${encode(getTrack(id)?.title ?? '')}</span><div class="audio-track-actions">
        <button type="button" class="button" data-audio-order="up" aria-label="Переместить выше: ${encode(getTrack(id)?.title ?? '')}" title="Переместить выше" ${index ? '' : 'disabled'}>${icon('up')}</button>
        <button type="button" class="button" data-audio-order="down" aria-label="Переместить ниже: ${encode(getTrack(id)?.title ?? '')}" title="Переместить ниже" ${index + 1 < draft.tracks.length ? '' : 'disabled'}>${icon('down')}</button>
        <button type="button" class="button" data-audio-order="remove">Убрать</button>
      </div></li>`).join('');
    if (focusIndex !== undefined) order.querySelector(`[data-order-index="${focusIndex}"] button:not([disabled])`)?.focus();
    draft.picker.render();
  }

  function editPlaylist(playlist) {
    draft = { id: playlist?.id ?? null, tracks: [...(playlist?.tracks ?? [])] };
    const currentDraft = draft;
    entry.open({
      title: playlist ? 'Изменить плейлист' : 'Новый плейлист',
      context: 'Треки играют в порядке списка.',
      fields: `<label for="audio-playlist-name">Название плейлиста</label>
        <input id="audio-playlist-name" name="name" maxlength="90" value="${encode(playlist?.name ?? '')}" required>
        ${playlistPickerFields()}
        <ol id="audio-playlist-order"></ol>
        ${playlist ? '<button type="button" class="button" data-audio-order="delete">Удалить плейлист</button>' : ''}`,
      caption: 'Сохранить плейлист',
      submit: fields => {
        if (currentDraft.picker.pending) {
          entry.reportError('Нажмите «Добавить выбранные», чтобы включить отмеченные треки в плейлист.');
          currentDraft.picker.focus();
          return;
        }
        mutate({ type: 'save-playlist', id: currentDraft.id, tracks: currentDraft.tracks, name: fields.get('name') }, 'Плейлист сохранён.', true);
      },
      onClose: () => { if (draft === currentDraft) draft = null; }
    });
    currentDraft.picker = setupPlaylistPicker(library.tracks, () => currentDraft.tracks, selected => {
      entry.clearError();
      currentDraft.tracks.push(...selected);
      drawOrder();
    });
    drawOrder();
  }

  function confirmRemoval(type, id, label) {
    entry.open({
      title: type === 'remove-track' ? 'Удалить трек?' : 'Удалить плейлист?',
      context: label, danger: true, caption: 'Удалить',
      submit: () => mutate({ type, id }, 'Удалено.', true)
    });
    $('#entry-form [data-close]').focus();
  }

  $('#entry-dialog').addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button || busy) return;
    if (button.hasAttribute('data-audio-meta')) {
      const input = $('#audio-youtube-url');
      if (!input.reportValidity()) return;
      const url = input.value;
      button.disabled = true;
      entry.clearError();
      try {
        const result = await api({ type: 'metadata', url });
        if (!input.isConnected || input.value !== url) return;
        if (result.title && !$('#audio-track-title').value.trim()) $('#audio-track-title').value = result.title;
        if (result.thumbnail) {
          $('#audio-meta-preview').innerHTML = coverMarkup(result.thumbnail, 'track-cover');
        }
      } catch (error) {
        if (input.isConnected) entry.reportError(ipcMessage(error));
      } finally { button.disabled = false; }
      return;
    }
    if (button.dataset.audioEdit) {
      const track = getTrack($('#audio-edit-id')?.dataset.track);
      if (!track) return;
      if (button.dataset.audioEdit === 'remove') return confirmRemoval('remove-track', track.id, track.title);
      const generate = button.dataset.audioEdit === 'generate';
      const artToken = generate ? await requestArt('album',$('#audio-track-title').value) : undefined;
      if (generate && (!artToken || !button.isConnected)) return;
      const type = { generate: 'pick-audio-cover', cover: 'pick-audio-cover', 'clear-cover': 'remove-audio-cover',
        'refresh-cover': 'refresh-youtube-cover' }[button.dataset.audioEdit];
      if (!type) return;
      const status = $('#audio-cover-status');
      status.textContent = '';
      button.disabled = true;
      const saved = await mutate({ type, id: track.id, artToken }, 'Обложка обновлена.');
      button.disabled = false;
      if (saved && status.isConnected) status.textContent =
        type === 'refresh-youtube-cover' && library.covers[track.id] ? 'Миниатюра YouTube обновлена. Сейчас используется своя обложка.' : 'Обложка обновлена.';
      if (entry.isOpen() && $('#audio-edit-id')?.dataset.track === track.id) {
        // Keep the text the user has entered in this form when they change its cover.
        $('#audio-meta-preview').innerHTML = coverMarkup(coverFor(track), 'track-cover');
        const remove = $('[data-audio-edit="clear-cover"]');
        remove.hidden = !library.covers[track.id];
        if (button === remove && remove.hidden) $('[data-audio-edit="cover"]').focus();
      }
      return;
    }
    if (!draft || !$('#audio-playlist-order')) return;
    const command = button.dataset.audioOrder;
    if (command === 'delete') return confirmRemoval('remove-playlist', draft.id, $('#audio-playlist-name').value);
    if (!command) return;
    const index = Number(button.closest('[data-order-index]')?.dataset.orderIndex);
    if (!Number.isInteger(index)) return;
    const [item] = draft.tracks.splice(index, 1);
    let target = index;
    if (command === 'up' || command === 'down') {
      target = index + (command === 'up' ? -1 : 1);
      draft.tracks.splice(target, 0, item);
    }
    drawOrder(Math.min(target, draft.tracks.length - 1));
  });

  $('#audio-add-link').addEventListener('click', () => { if (!busy) editTrack(); });
  $('#audio-import').addEventListener('click', () => mutate({ type: 'import-local' }, 'Копия аудиофайла сохранена.'));
  $('#audio-new-playlist').addEventListener('click', () => { if (!busy) editPlaylist(); });
  filter.addEventListener('input', () => { trackPage = 0; renderTracks(); });
  paging.addEventListener('click', event => {
    const delta = Number(event.target.closest('button')?.dataset.pageDelta);
    if (!delta) return;
    trackPage += delta;
    renderTracks();
  });
  showPlayer.addEventListener('click', () => player.showDock());
  restore.addEventListener('click', () => {
    player.showDock();
    $('#audio-play').focus({ preventScroll: true });
  });
  tracks.addEventListener('click', event => {
    const button = event.target.closest('button[data-track-action]');
    const track = getTrack(button?.closest('[data-audio-track]').dataset.audioTrack);
    if (!track || busy) return;
    if (button.dataset.trackAction === 'play') player.start([track.id]);
    else editTrack(track);
  });
  playlists.addEventListener('click', event => {
    const button = event.target.closest('button');
    const playlist = library.playlists.find(item => item.id === button?.closest('[data-audio-playlist]').dataset.audioPlaylist);
    if (!playlist || busy) return;
    if (button.dataset.playlistAction === 'edit') editPlaylist(playlist);
    else if (button.dataset.playlistAction === 'start' || button.hasAttribute('data-playlist-start')) {
      player.start(playlist.tracks, Number(button.dataset.playlistStart ?? 0), playlist.name);
    }
  });

  $('#audio-open').addEventListener('click', async () => {
    beforeOpen?.();
    view.hidden = true;
    screen.hidden = false;
    updateNavigation();
    $('#audio-library-title').focus({ preventScroll: true });
    $('#app-surface').scrollTop = 0;
    if (loaded) return;
    try {
      library = await api({ type: 'library' });
      loaded = true;
      player.configure(library);
      render();
    } catch (error) { report(ipcMessage(error), true); }
  });

  return {
    isOpen: () => !screen.hidden,
    async startAsset(kind,id) {
      if(!loaded) {
        library = await api({type:'library'});
        loaded = true;
        player.configure(library);
        render();
      }
      if(kind==='track'&&getTrack(id)) return player.start([id]);
      const playlist=kind==='playlist'&&library.playlists.find(item=>item.id===id);
      if(playlist) return player.start(playlist.tracks,0,playlist.name);
      throw new Error('Аудиозапись недоступна.');
    },
    hide() {
      screen.hidden = true;
      view.hidden = false;
      updateNavigation();
    }
  };
}
