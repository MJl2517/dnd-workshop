// This page has no preload or Electron IPC. It can only host the public IFrame API.
let player;
let request;
let ready = false;
let apiLoading = false;
let state = 'idle';
let error = 0;
const host = document.querySelector('#player');

function destroy() {
  const previous = player;
  player = null;
  ready = false;
  previous?.destroy();
  host.replaceChildren();
}

function mount() {
  if (!request || !window.YT?.Player) return;
  destroy();
  const slot = document.createElement('div');
  host.append(slot);
  player = new window.YT.Player(slot, {
    width: '100%', height: '100%', videoId: request.videoId,
    playerVars: { origin: location.origin, controls: 1, playsinline: 1, start: request.start },
    events: {
      onReady(event) {
        if (event.target !== player) return;
        ready = true;
        state = 'paused';
        player.setVolume(request.volume);
        if (request.playing) player.playVideo();
      },
      onStateChange(event) {
        if (event.target !== player) return;
        state = ({ 0: 'ended', 1: 'playing', 2: 'paused', 3: 'buffering', 5: 'paused' })[event.data] ?? 'loading';
        if (event.data === 1 || event.data === 2) request.playing = event.data === 1;
      },
      onError(event) {
        if (event.target !== player) return;
        state = 'error';
        error = Number(event.data);
      },
      onAutoplayBlocked(event) {
        if (event.target !== player) return;
        state = 'blocked';
      }
    }
  });
}

function ensureApi() {
  if (window.YT?.Player) return mount();
  if (apiLoading) return;
  apiLoading = true;
  window.onYouTubeIframeAPIReady = () => {
    apiLoading = false;
    mount();
  };
  const script = document.createElement('script');
  script.src = 'https://www.youtube.com/iframe_api';
  script.onerror = () => {
    script.remove();
    apiLoading = false;
    if (request) state = 'network';
  };
  document.head.append(script);
}

window.workshopPlayer = (command, value) => {
  if (command === 'load') {
    if (!/^[A-Za-z0-9_-]{11}$/.test(value.videoId)) return;
    request = { ...value };
    state = 'loading';
    error = 0;
    ensureApi();
  } else if (command === 'stop') {
    request = null;
    destroy();
    state = 'idle';
  } else if (request && command === 'pause') {
    request.playing = false;
    if (ready) player.pauseVideo();
  } else if (request && command === 'play') {
    request.playing = true;
    if (ready) player.playVideo();
  } else if (request && command === 'volume') {
    request.volume = value;
    if (ready) player.setVolume(value);
  } else if (request && ready && command === 'seek') {
    player.seekTo(value, true);
    if (!request.playing) player.pauseVideo();
  }
};

window.workshopSnapshot = () => ({
  generation: request?.generation ?? 0, state, error,
  position: ready ? player.getCurrentTime() : 0,
  duration: ready ? player.getDuration() : 0,
  volume: ready ? player.getVolume() : request?.volume ?? 0
});
