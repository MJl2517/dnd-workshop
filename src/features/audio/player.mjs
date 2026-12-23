import { $, icon, ipcMessage } from '../../renderer/ui/markup.mjs';
import { repeatModes, stepQueue } from './model.mjs';
import { setupDockPlacement } from './dock-placement.mjs';

const youtubeErrors = {
  2: 'YouTube не принял идентификатор видео.',
  5: 'YouTube не смог воспроизвести это видео.',
  100: 'Видео удалено, закрыто или недоступно.',
  101: 'Владелец запретил встраивание видео.',
  150: 'Владелец запретил встраивание видео.',
  153: 'YouTube не принял идентификацию встроенного плеера.'
};
const repeatLabels = { off: ['Выкл.', 'выключен'], track: ['Трек', 'трек'], list: ['Очередь', 'очередь'] };

function time(seconds) {
  const total = Math.floor(seconds || 0);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function setupAudioPlayer({ api, getTrack, savePreference, onSelection }) {
  const dock = $('#audio-dock');
  const slot = $('#youtube-slot');
  const media = $('#audio-local');
  const title = $('#audio-current');
  const status = $('#audio-status');
  const progress = $('#audio-position');
  const volumeControl = $('#audio-volume');
  const play = $('#audio-play');
  const next = $('#audio-next');
  const previous = $('#audio-previous');
  const repeatControl = $('#audio-repeat');
  const openYouTube = $('#audio-external');
  const placement = setupDockPlacement(dock, $('#audio-move'), () => layout());
  let queue = [];
  let index = -1;
  let playlistName = '';
  let current;
  let generation = 0;
  let volume = 70;
  let repeat = 'off';
  let phase = 'idle';
  let seconds = 0;
  let duration = 0;
  let error = '';
  let seeking = false;
  let reading = false;
  let lastBounds;
  let loading = false;
  let startedAt;

  function invoke(action) {
    return api(action);
  }

  function youtube(command, value, token = generation) {
    return invoke({ type: 'youtube-control', token, command, value });
  }

  function paint() {
    title.textContent = current?.title ?? 'Трек не выбран';
    title.title = title.textContent;
    const queueLabel = $('#audio-queue');
    queueLabel.textContent = current ? [playlistName, queue.length > 1 ? `${index + 1} из ${queue.length}` : ''].filter(Boolean).join(' · ') : '';
    queueLabel.title = queueLabel.textContent;
    const labels = { idle: '', loading: 'Загрузка…', paused: 'На паузе', playing: '', buffering: 'Буферизация…',
      blocked: 'Нажмите кнопку Play в плеере YouTube.', ended: 'Очередь дошла до конца.' };
    status.textContent = error || labels[phase] || '';
    status.dataset.error = Boolean(error);
    const active = ['playing', 'buffering', 'loading'].includes(phase);
    if (play.dataset.playing !== String(active)) {
      play.dataset.playing = String(active);
      play.innerHTML = active ? `${icon('pause')}Пауза` : `${icon('play')}Играть`;
    }
    play.disabled = !current;
    next.disabled = stepQueue(index, queue.length, 1, repeat) === null;
    previous.disabled = stepQueue(index, queue.length, -1, repeat) === null;
    const [short, label] = repeatLabels[repeat];
    if (repeatControl.dataset.mode !== repeat) {
      repeatControl.dataset.mode = repeat;
      repeatControl.innerHTML = `${icon('repeat')}${short}`;
      repeatControl.setAttribute('aria-label', `Режим повтора: ${label}`);
    }
    openYouTube.hidden = current?.kind !== 'youtube';
    progress.disabled = duration <= 0;
    if (!seeking) {
      progress.max = String(duration || 1);
      progress.value = String(Math.min(seconds, duration));
    }
    $('#audio-clock').textContent = `${time(seeking ? Number(progress.value) : seconds)} / ${time(duration)}`;
    onSelection(Boolean(current), !dock.hidden, current?.id);
  }

  function measure() {
    if (current?.kind !== 'youtube' || dock.hidden || document.hidden) return null;
    const { left, top, right, bottom } = slot.getBoundingClientRect();
    const dockTop = dock.getBoundingClientRect().top + dock.clientTop;
    if (top < dockTop || bottom > dockTop + dock.clientHeight) return null;
    // The native video and every open dialog need separate visible space.
    for (const dialog of document.querySelectorAll('dialog[open]')) {
      const rect = dialog.getBoundingClientRect();
      if (rect.left < right && rect.right > left && rect.top < bottom && rect.bottom > top) return null;
    }
    const x = Math.ceil(left);
    const y = Math.ceil(top);
    const width = Math.floor(right) - x;
    const height = Math.floor(bottom) - y;
    return width >= 200 && height >= 200 && x >= 0 && y >= 0 && right <= innerWidth && bottom <= innerHeight
      ? { x, y, width, height } : null;
  }

  function layout(force = false) {
    document.body.classList.toggle('video-docked', !dock.hidden && current?.kind === 'youtube');
    placement.sync();
    const bounds = measure();
    const key = JSON.stringify(bounds);
    if (!force && key === lastBounds) return Promise.resolve(bounds);
    lastBounds = key;
    if (!bounds && current?.kind === 'youtube' && !['idle', 'error', 'ended'].includes(phase)) {
      phase = 'paused';
      paint();
    }
    return invoke({ type: 'layout', bounds }).catch(() => {}).then(() => bounds);
  }

  function showDock() {
    dock.hidden = false;
    document.body.classList.add('audio-docked');
    paint();
    return layout(true);
  }

  function unload() {
    if (current?.kind === 'youtube') youtube('stop').catch(() => {});
    else {
      media.pause();
      media.removeAttribute('src');
      media.load();
    }
  }

  function stop() {
    unload();
    generation++;
    current = null;
    index = -1;
    queue = [];
    phase = 'idle';
    error = '';
    duration = seconds = 0;
    dock.hidden = true;
    slot.hidden = true;
    document.body.classList.remove('audio-docked');
    layout(true);
    paint();
  }

  function fail(message) {
    if (current?.kind === 'youtube') {
      youtube('pause').catch(() => {});
      openYouTube.closest('details').open = true;
    }
    error = message;
    phase = 'error';
    paint();
  }

  async function load(indexToPlay) {
    unload();
    generation++;
    const token = generation;
    index = indexToPlay;
    current = getTrack(queue[index]);
    if (!current) return stop();
    slot.hidden = current.kind !== 'youtube';
    error = '';
    seconds = duration = 0;
    phase = 'loading';
    loading = true;
    startedAt = Date.now();
    try {
      await showDock();
      if (token !== generation) return;
      if (current.kind === 'youtube') {
        await invoke({ type: 'youtube-load', id: current.id, token, volume, start: 0, playing: true });
      } else {
        media.volume = volume / 100;
        media.src = `workshop-audio://track/${current.id}`;
        await media.play();
      }
    } catch (reason) {
      if (token === generation) fail(ipcMessage(reason));
    } finally {
      if (token === generation) loading = false;
    }
  }

  function step(direction, ended = false) {
    let target = stepQueue(index, queue.length, direction, repeat, ended);
    // A track may have been removed from the library after this queue was started.
    for (let checked = 0; target !== null && checked < queue.length; checked++) {
      if (getTrack(queue[target])) return load(target);
      target = stepQueue(target, queue.length, direction, repeat);
    }
    if (ended) {
      phase = 'ended';
      paint();
    }
  }

  function pause() {
    if (current?.kind === 'youtube') youtube('pause').catch(() => {});
    else media.pause();
    if (current && !['error', 'ended'].includes(phase)) phase = 'paused';
    paint();
  }

  async function toggle() {
    if (!current) return;
    if (phase === 'playing' || phase === 'buffering' || phase === 'loading') return pause();
    if (phase === 'ended' || phase === 'error') return load(index);
    try {
      await showDock();
      if (current.kind === 'youtube') await youtube('play');
      else await media.play();
    } catch (reason) { fail(ipcMessage(reason)); }
  }

  async function poll() {
    if (!current || current.kind !== 'youtube' || reading || loading) return;
    const token = generation;
    reading = true;
    try {
      const sample = await invoke({ type: 'youtube-status' });
      if (token !== generation || current?.kind !== 'youtube') return;
      if (sample?.token !== token) {
        if (phase === 'loading' && Date.now() - startedAt > 12_000) fail('YouTube не загрузил плеер. Проверьте сеть или откройте видео на YouTube.');
        return;
      }
      seconds = sample.position;
      duration = sample.duration;
      const nextState = sample.state;
      if (nextState === 'error') return fail(youtubeErrors[sample.error] ?? 'YouTube не смог воспроизвести видео.');
      if (nextState === 'network' || (nextState === 'loading' && Date.now() - startedAt > 15_000 && measure())) {
        return fail('YouTube не загрузил видео. Проверьте сеть или откройте его на YouTube.');
      }
      if (nextState === 'ended' && phase !== 'ended') {
        phase = 'ended';
        return step(1, true);
      }
      if (nextState !== 'idle' && phase !== 'error') phase = measure() ? nextState : 'paused';
      paint();
    } catch {
      if (token === generation && phase === 'loading') fail('Плеер YouTube недоступен.');
    } finally {
      reading = false;
    }
  }

  media.addEventListener('ended', () => { if (current?.kind === 'local') step(1, true); });
  media.addEventListener('error', () => { if (current?.kind === 'local' && media.hasAttribute('src')) fail('Этот аудиофайл не удалось воспроизвести.'); });
  for (const event of ['timeupdate', 'durationchange', 'play', 'pause']) {
    media.addEventListener(event, () => {
      if (current?.kind !== 'local' || !media.hasAttribute('src') || phase === 'error') return;
      seconds = media.currentTime;
      duration = Number.isFinite(media.duration) ? media.duration : 0;
      if (!media.ended) phase = media.paused ? 'paused' : 'playing';
      paint();
    });
  }
  progress.addEventListener('input', () => { seeking = true; paint(); });
  progress.addEventListener('change', () => {
    const point = Number(progress.value);
    seeking = false;
    seconds = point;
    if (current?.kind === 'youtube') youtube('seek', point).catch(reason => fail(ipcMessage(reason)));
    else if (current) media.currentTime = point;
    paint();
  });
  volumeControl.addEventListener('input', () => {
    volume = Number(volumeControl.value);
    $('#audio-volume-value').textContent = `${volume}%`;
    media.volume = volume / 100;
    if (current?.kind === 'youtube') youtube('volume', volume).catch(() => {});
  });
  volumeControl.addEventListener('change', () => savePreference({ type: 'volume', volume }));
  repeatControl.addEventListener('click', () => {
    repeat = repeatModes[(repeatModes.indexOf(repeat) + 1) % repeatModes.length];
    paint();
    savePreference({ type: 'repeat', repeat });
  });
  previous.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  play.addEventListener('click', toggle);
  openYouTube.addEventListener('click', () => invoke({ type: 'open-youtube', id: current?.id }).catch(reason => fail(ipcMessage(reason))));
  $('#audio-hide').addEventListener('click', () => {
    pause();
    dock.hidden = true;
    document.body.classList.remove('audio-docked');
    layout(true);
    paint();
    $('#audio-open').focus({ preventScroll: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && current?.kind === 'youtube') pause();
    layout(true);
  });
  const observer = new MutationObserver(changes => {
    if (changes.some(change => change.type === 'attributes' ||
      [...change.addedNodes, ...change.removedNodes].some(node => node.matches?.('dialog[open]')))) layout();
  });
  observer.observe(document.body, {subtree:true, childList:true, attributes:true, attributeFilter:['open']});
  const resizeObserver = new ResizeObserver(() => layout());
  resizeObserver.observe(slot);
  resizeObserver.observe(dock);
  dock.addEventListener('scroll', () => layout(), { passive: true });
  window.addEventListener('resize', () => layout());
  setInterval(poll, 350);
  paint();

  return {
    start(tracks, startIndex = 0, name = '') {
      queue = [...tracks];
      playlistName = name;
      return load(startIndex);
    },
    get currentId() { return current?.id; },
    refreshTitle() {
      const updated = current && getTrack(current.id);
      if (updated && current) current = updated;
      paint();
    },
    configure(state) {
      volume = state.volume;
      repeat = state.repeat;
      volumeControl.value = String(volume);
      $('#audio-volume-value').textContent = `${volume}%`;
      media.volume = volume / 100;
      paint();
    },
    showDock,
    stop
  };
}
