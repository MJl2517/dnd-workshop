import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { WebContentsView, session, shell } from 'electron';
import { isVideoId } from './model.mjs';

const assets = { 'index.html': 'text/html', 'player.js': 'text/javascript', 'player.css': 'text/css' };
const csp = "default-src 'none'; script-src 'self' https://www.youtube.com https://s.ytimg.com; style-src 'self'; frame-src https://www.youtube.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

async function localDocument() {
  const files = Object.fromEntries(await Promise.all(Object.entries(assets).map(async ([name, mime]) => [
    name, { mime, bytes: await readFile(new URL(`./embed/${name}`, import.meta.url)) }
  ])));
  const prefix = `/${randomUUID()}/`;
  let host;
  const server = createServer((request, response) => {
    const name = request.url?.startsWith(prefix) ? request.url.slice(prefix.length) : '';
    if (request.method !== 'GET' || request.headers.host !== host || !Object.hasOwn(files, name)) {
      response.writeHead(404).end();
      return;
    }
    const file = files[name];
    response.writeHead(200, {
      'Content-Type': `${file.mime}; charset=utf-8`, 'Content-Security-Policy': csp,
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cache-Control': 'no-store'
    }).end(file.bytes);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  host = `127.0.0.1:${server.address().port}`;
  return { url: `http://${host}${prefix}index.html`, close: () => server.close() };
}

const allowedStates = new Set(['idle', 'loading', 'playing', 'paused', 'buffering', 'blocked', 'ended', 'error', 'network']);
const finite = value => Number.isFinite(value) && value >= 0 ? value : 0;

export function youtubeView(window) {
  let host;
  let view;
  let setup;
  let bounds;
  let generation = 0;
  let suspended = false;
  let disposed = false;

  function validBounds(rect) {
    if (!rect || !['x', 'y', 'width', 'height'].every(key => Number.isSafeInteger(rect[key]))) return null;
    const { width, height } = window.getContentBounds();
    if (rect.width < 200 || rect.height < 200 || rect.x < 0 || rect.y < 0 ||
        rect.x + rect.width > width || rect.y + rect.height > height) return null;
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  }

  function visible() {
    return Boolean(bounds && !suspended && !disposed && window.isVisible() && !window.isMinimized());
  }

  function run(script, gesture = false) {
    if (!view || view.webContents.isDestroyed() || view.webContents.getURL() !== host?.url) return Promise.resolve(null);
    return view.webContents.executeJavaScript(script, gesture).catch(() => null);
  }

  function send(command, value = null, gesture = false) {
    return run(`window.workshopPlayer?.(${JSON.stringify(command)},${JSON.stringify(value)})`, gesture);
  }

  function show() {
    if (!view || view.webContents.isDestroyed()) return;
    const onScreen = visible();
    if (!onScreen) send('pause');
    // Mute immediately on hide while the isolated API processes its pause command.
    view.webContents.audioMuted = !onScreen;
    if (onScreen) view.setBounds(bounds);
    view.setVisible(onScreen);
  }

  async function create() {
    const document = await localDocument();
    if (disposed) {
      document.close();
      return;
    }
    host = document;
    const partition = session.fromPartition(`youtube-audio-${randomUUID()}`);
    partition.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    partition.setPermissionCheckHandler(() => false);
    view = new WebContentsView({
      webPreferences: {
        session: partition, nodeIntegration: false, contextIsolation: true, sandbox: true,
        webSecurity: true, devTools: false
      }
    });
    const contents = view.webContents;
    contents.on('will-navigate', event => event.preventDefault());
    contents.on('will-attach-webview', event => event.preventDefault());
    contents.setWindowOpenHandler(({ url, disposition }) => {
      // Hand off direct YouTube links opened by the player. Other pop-ups stay isolated.
      if (['foreground-tab', 'background-tab'].includes(disposition) && /^https:\/\/www\.youtube\.com\//.test(url)) {
        shell.openExternal(url).catch(() => {});
      }
      return { action: 'deny' };
    });
    view.setVisible(false);
    window.contentView.addChildView(view);
    await contents.loadURL(host.url);
  }

  window.on('minimize', () => { suspended = true; show(); });
  window.on('hide', () => { suspended = true; show(); });
  window.on('restore', () => { suspended = false; show(); });
  window.on('show', () => { suspended = false; show(); });
  window.on('close', () => { suspended = true; show(); });
  window.on('resize', () => { bounds = validBounds(bounds); show(); });
  window.on('closed', () => {
    disposed = true;
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
    host?.close();
  });

  return {
    layout(rect) { bounds = validBounds(rect); show(); },
    async load(videoId, { volume, start, playing, token }) {
      if (!isVideoId(videoId) || !visible()) throw new Error('Для запуска оставьте плеер YouTube полностью видимым.');
      generation = token;
      setup ??= create().catch(error => {
        setup = undefined;
        if (view && !view.webContents.isDestroyed()) {
          window.contentView.removeChildView(view);
          view.webContents.close();
        }
        view = undefined;
        host?.close();
        host = undefined;
        throw error;
      });
      await setup;
      if (generation !== token || disposed) return;
      show();
      await send('load', { videoId, generation: token, volume, start, playing: playing && visible() }, playing && visible());
    },
    command(command, value, token) {
      if (token !== generation) return null;
      if (command === 'play' && !visible()) throw new Error('Для воспроизведения покажите плеер YouTube.');
      if (command === 'stop') generation = 0;
      return send(command, value, command === 'play');
    },
    async status() {
      const state = await run('window.workshopSnapshot?.()');
      if (state?.generation !== generation || !allowedStates.has(state?.state)) return null;
      if (!visible() && state.state === 'playing') send('pause');
      return { token: generation, state: state.state, error: finite(state.error), position: finite(state.position),
        duration: finite(state.duration), volume: Math.min(100, finite(state.volume)) };
    }
  };
}
