// The room itself must always be live. Only an offline notice works without the host.
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.mode!=='navigate'||new URL(request.url).pathname!=='/')return;
  event.respondWith(fetch(request).catch(()=>new Response(
    '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="dark"><title>Игровая комната</title><h1>Нет связи с мастером</h1><p>Проверьте Wi-Fi и убедитесь, что комната открыта.</p><a href="/">Подключиться снова</a></html>',
    {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})));
});
