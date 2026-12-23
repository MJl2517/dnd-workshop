import {createServer} from 'node:http';
import {createServer as httpsServer} from 'node:https';
import {networkInterfaces} from 'node:os';
import {isIPv4} from 'node:net';
import {lookup} from 'node:dns/promises';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {statusIcons} from '../battle/effects.mjs';
import QRCode from './qr/index.js';

const files=new Map([['/','phone.html','text/html'],['/phone.css','phone.css','text/css'],['/player-map.js','../pointcrawl/player-map.js','text/javascript'],
  ['/player-map.css','../pointcrawl/player-map.css','text/css'],['/personal.js','personal.js','text/javascript'],['/phone.js','phone.js','text/javascript'],['/lookup.js','lookup.js','text/javascript'],['/inline.js','../reference/inline.mjs','text/javascript']].map(
  ([url,name,mime])=>[url,[mime+'; charset=utf-8',readFileSync(new URL(name,import.meta.url))]]));
const icons=[192,512].map(size=>({src:'/icon-'+size+'.png',sizes:size+'x'+size,type:'image/png'}));
for(const {src} of icons)files.set(src,['image/png',readFileSync(new URL('.'+src,import.meta.url))]);
for(const name of ['jsQR.js','sw.js','install.js'])files.set('/'+name,['text/javascript; charset=utf-8',readFileSync(new URL(name,import.meta.url))]);
files.set('/manifest.webmanifest',['application/manifest+json',JSON.stringify({
  id:'/',start_url:'/',scope:'/',name:'Игровая комната · D&D Мастерская',short_name:'Комната',lang:'ru',
  display:'standalone',background_color:'#101716',theme_color:'#101716',icons,launch_handler:{client_mode:'navigate-existing'}
})]);
for (const icon of new Set(Object.values(statusIcons))) {
  const path = new URL('../battle/statuses/' + icon + '.svg', import.meta.url);
  files.set('/statuses/' + icon + '.svg', ['image/svg+xml', readFileSync(path)]);
}
export const key=()=>randomBytes(24).toString('base64url');
export const code=()=>randomBytes(3).toString('hex').toUpperCase();
export function interfaces(){
  return Object.entries(networkInterfaces()).flatMap(([name,rows])=>rows.filter(i=>isIPv4(i.address)&&
    (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address)||i.address==='127.0.0.1'))
    .map(({address,netmask})=>({address,netmask,name:address==='127.0.0.1'?'Только этот компьютер':name})))
    .sort((a,b)=>Number(a.address==='127.0.0.1')-Number(b.address==='127.0.0.1'));
}
export function invite(address,pin){
  const qr=new QRCode(0,0);
  qr.addData(address+'/#'+pin);
  qr.make();
  const size=qr.getModuleCount()+8;
  let path='';
  for(let y=4;y<size-4;y++) for(let x=4;x<size-4;x++)
    if(qr.isDark(y-4,x-4)) path+='M'+x+' '+y+'h1v1h-1z';
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="${path}"/></svg>`;
  return {address,pin,qr:'data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64')};
}
const ipNumber=ip=>ip.split('.').reduce((n,x)=>(n<<8)+Number(x),0);
export async function listen({address,domain='',port,tls},dispatch,resolve=lookup) {
  const local=interfaces().find(i=>i.address===address);
  if(!local||![80,8080,8787,8888].includes(port)) throw Error('Выберите локальный интерфейс и порт.');
  const scheme=tls?'https://':'http://';
  if(tls&&port===80)port=443;
  const ip=scheme+address+(port===(tls?443:80)?'':':'+port);
  let alias;
  if(domain) {
    if(typeof domain!=='string'||!/^[a-z0-9](?:[a-z0-9-]{0,40}[a-z0-9])?\.home\.arpa$/.test(domain)) throw Error('Укажите локальное имя вида party.home.arpa');
    // Phones resolve the table's router alias. The host VPN may intercept even local DNS.
    if(domain!=='dnd.home.arpa'){
      const answers=await resolve(domain,{family:4,all:true}).catch(()=>[]);
      if(!answers.length||answers.some(row=>row.address!==address)) throw Error('Имя не указывает на выбранный IP на этом ПК. Проверьте DNS роутера или оставьте поле пустым.');
    }
    alias=ip.replace(address,domain);
  }
  const rates=new Map();
  const cookie='workshop_'+port;
  const server=(tls?httpsServer:createServer)({...tls,requestTimeout:7000,headersTimeout:5000,maxHeaderSize:4096},async(req,res)=>{
    const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; worker-src 'self'; manifest-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'");
    const remote=req.socket.remoteAddress, host=scheme+req.headers.host;
    if(!isIPv4(remote)||((ipNumber(remote)^ipNumber(address))&ipNumber(local.netmask))!==0||
       !(host===ip||alias&&host===alias)) return send(403,{});
    const now=Date.now();
    let rate=rates.get(remote);
    if(!rate||rate.end<now){
      for(const [id,r] of rates) if(r.end<now) rates.delete(id);
      if(rates.size>=128) return send(429,{});
      rates.set(remote,rate={end:now+60000,total:0,join:0});
    }
    if(++rate.total>150) return send(429,{});
    if(req.method==='GET'&&files.has(req.url)){
      const [type,data]=files.get(req.url);
      res.writeHead(200,{'Content-Type':type});res.end(data);return;
    }
    if(req.method!=='POST'||req.url!=='/api'||req.headers.origin!==host||
       req.headers['content-type']!=='application/json'||!(Number(req.headers['content-length'])<=12288)) return send(403,{});
    try{
      let body='';
      for await(const part of req) body+=part.toString('latin1');
      const action=JSON.parse(Buffer.from(body,'latin1').toString('utf8'));
      if(body.length>2048&&action.type!=='write'&&action.type!=='erase')return send(413,{});
      if(action.type==='join'&&++rate.join>10) return send(429,{});
      const saved=req.headers.cookie?.split(/;\s*/).find(c=>c.startsWith(cookie+'='))?.slice(cookie.length+1);
      const resume=action.type==='resume';
      const result=resume
        ? saved && await dispatch({type:'sync'},saved)
        : await dispatch(action,req.headers.authorization);
      if(resume&&result)result.session=saved;
      if(result?.session||resume||(action.type==='leave'&&saved===req.headers.authorization)){
        const value=result?.session||'';
        res.setHeader('Set-Cookie',cookie+'='+value+'; Path=/api; HttpOnly; SameSite=Strict; Max-Age='+(value?2592000:0)+(tls?'; Secure':''));
      }
      send(result?200:401,result||{});
    }catch{send(400,{error:'Действие недоступно. Проверьте состав группы, карту и результаты бросков.'});}
  });
  server.maxConnections=64;
  server.setTimeout(10000,socket=>socket.destroy());
  await new Promise((ok,fail)=>{
    server.once('error',fail);
    server.listen(port,address,()=>{server.off('error',fail);ok();});
  }).catch(()=>{throw Error('Не удалось открыть сервер. Попробуйте другой порт.');});
  return {ip,alias,close(){server.close();server.closeAllConnections();}};
}
