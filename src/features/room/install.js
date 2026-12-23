'use strict';
let installPrompt;
window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  installPrompt=event;
});
if(isSecureContext && 'serviceWorker' in navigator)
  navigator.serviceWorker.register('/sw.js').catch(()=>{});

function installButton(){
  return matchMedia('(display-mode: standalone)').matches||navigator.standalone?'':'<button data-install>На экран «Домой»</button>';
}
document.addEventListener('click',async event=>{
  if(!event.target.closest('[data-install]'))return;
  if(installPrompt){
    const prompt=installPrompt;
    installPrompt=null;
    await prompt.prompt();
    return;
  }
  const apple=/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
  const guide=$('#install-help');
  guide.hidden=!guide.hidden;
  guide.textContent=(apple?'Safari → Поделиться → На экран «Домой» → Открывать как веб-приложение.':'Откройте меню браузера → Добавить на главный экран или Установить приложение.')+
    (isSecureContext?'':' По HTTP может быть доступен только ярлык. Для установки нужен HTTPS.')+
    ' Если вход не перенёсся, откройте приложение и отсканируйте QR до выбора героя.';
});
document.addEventListener('change',async event=>{
  if(event.target.id!=='scan')return;
  const file=event.target.files[0];
  event.target.value='';
  if(!file)return;
  let image;
  try{
    if(!file.type.startsWith('image/')||file.size>25*1024*1024)throw Error();
    if(!window.jsQR)await import('/jsQR.js');
    image=await createImageBitmap(file);
    const scale=Math.min(1,1500/Math.max(image.width,image.height));
    const canvas=document.createElement('canvas');
    const w=canvas.width=Math.round(image.width*scale),h=canvas.height=Math.round(image.height*scale);
    const ctx=canvas.getContext('2d');
    ctx.drawImage(image,0,0,w,h);
    const code=window.jsQR(ctx.getImageData(0,0,w,h).data,w,h);
    const url=new URL(code.data);
    if(url.origin!==location.origin||url.pathname!=='/'||url.search||!/^#[0-9a-f]{6}$/i.test(url.hash)){
      $('#message').textContent='QR другого адреса. Откройте его камерой телефона.';
      return;
    }
    if(!$('#login'))return;
    pin=$('#login input').value=url.hash.slice(1).toUpperCase();
    send({type:'join',pin});
  }catch{
    $('#message').textContent='Не удалось прочитать QR. Снимите его крупнее или введите код вручную.';
  }finally{image?.close();}
});
