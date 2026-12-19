import { $, encode, icon } from '../../renderer/ui/markup.mjs';
import { catalogPage } from './catalog.mjs';

const fresh = () => ({ query:'', source:'', sorted:false, page:0 });
const countLabel = n => n+' '+(n%100>=11 && n%100<=14 ? 'треков' : n%10===1 ? 'трек' : [2,3,4].includes(n%10) ? 'трека' : 'треков');
const number = n => String(n).padStart(2,'0');
const control = (key,label,glyph) => `<button class="plain" ${key} aria-label="${label}" title="${label}">${icon(glyph)}</button>`;

export function audioBrowser({screen,coverFor,play,editTrack,editPlaylist,busy}) {
  const filter=$('#audio-filter'), tracks=$('#audio-tracks'), lists=$('#audio-playlists');
  const detail=$('#audio-detail'), musicTab=$('#music-tab'), listsTab=$('#lists-tab');
  const source=$('#audio-source'), sort=$('#audio-sort'), reset=$('#audio-reset');
  const music=fresh(), albums=fresh();
  let state=music, selected, activeId, library={tracks:[]}, byId, index=[];
  const toolbar=screen.querySelector('.sound-tools');
  toolbar.insertAdjacentHTML('afterend','<nav id="audio-catalog-pager" aria-label="Страницы аудиотеки" hidden></nav>');
  const pager=$('#audio-catalog-pager');
  lists.insertAdjacentHTML('afterend','<nav id="audio-bottom-pager" aria-label="Страницы в конце списка" hidden></nav>');
  const footer=$('#audio-bottom-pager');

  function cover(track) {
    const url=coverFor(track);
    return url ? `<img loading="lazy" src="${encode(url)}" alt="">` :
      `<span class="sound-pattern tone-${track.id.charCodeAt(0)%5}" aria-hidden="true">${icon('music')}</span>`;
  }

  // A fixed landscape for each collection, even when none of its tracks have artwork.
  function landscape(id) {
    let seed=Array.from(id).reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,7);
    const rand = limit => {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      return Math.floor(seed*limit/4294967296);
    };
    const stars=Array.from({length:34},()=>'<circle cx="'+rand(420)+'" cy="'+rand(114)+'" r="'+(rand(13)+4)/10+'"/>').join('');
    const layers=[0,1,2].map(n=>{
      const points=Array.from({length:15},(_,i)=>i*30+','+(72+n*34+rand(48)));
      return '<polygon opacity="'+(.32+n*.22)+'" points="0,201 '+points.join(' ')+' 420,201"/>';
    }).join('');
    const trees=Array.from({length:28},()=>{
      const x=rand(420),h=rand(75)+16;
      return '<path transform="translate('+x+' 200) scale('+h/100+')" d="M0 -100L-12 -61H-7L-19 -34H-11L-26 0H26L11 -34H19L7 -61H12Z"/>';
    }).join('');
    return '<svg class="sound-pattern tone-'+rand(5)+'" viewBox="0 0 420 200" aria-hidden="true" preserveAspectRatio="xMidYMid slice">'+
      '<g fill="#ffe5b8">'+stars+'<circle cx="'+(65+rand(290))+'" cy="'+(54+rand(34))+'" r="'+(16+rand(20))+'"/></g>'+
      '<g fill="#091315">'+layers+trees+'</g></svg>';
  }

  function playlistCard({list,entries}) {
    const images=entries.filter(coverFor);
    const art=images.slice(0,images.length>=4 ? 4 : 1);
    return `<article class="audio-playlist" data-audio-playlist="${encode(list.id)}">
      <button class="album-open" data-list="open" aria-label="Открыть плейлист ${encode(list.name)}">
        <span class="album-art ${art.length===4?'mosaic':''}">${art.map(cover).join('') || landscape(list.id)}</span>
      </button>
      <div class="album-meta"><h3><button data-list="open" title="${encode(list.name)}">${encode(list.name)}</button></h3>
        <span class="caption">${countLabel(entries.length)}</span>
        ${control('data-list="edit"','Изменить список','edit')}
        <button class="sound-play plain" data-list="play" aria-label="С начала" title="С начала" ${entries.length?'':'disabled'}>${icon('play')}</button>
      </div>
    </article>`;
  }

  function row(track,i) {
    const {id,title,kind,tags}=track;
    return `<article class="audio-track" data-audio-track="${encode(id)}" ${id===activeId?'aria-current="true"':''}>
      <span class="track-number">${number(i+1)}</span>
      ${control('data-song="play"',selected?'Начать с трека '+encode(title):'Воспроизвести','play')}
      <div class="audio-thumb">${cover(track)}</div>
      <h3 title="${encode(title)}">${encode(title)}</h3>
      <div class="sound-tags">${tags.slice(0,3).map(tag=>`<button title="${encode(tag)}" data-tag="${encode(tag)}">${encode(tag)}</button>`).join('')}${tags.length>3?`<small title="${encode(tags.slice(3).join(', '))}">+${tags.length-3}</small>`:''}</div>
      <span class="sound-format" data-kind="${kind}">${kind==='youtube'?'YouTube':encode(track.format.toUpperCase())}</span>
      ${control('data-song="edit"','Изменить','edit')}
    </article>`;
  }

  function pages({pages,page}) {
    const start=Math.max(0,Math.min(page-1,pages-3));
    const numbers=[...new Set([0,start,start+1,start+2,pages-1])].filter(n=>n<pages);
    const buttons=numbers.map((n,i)=>`${n-numbers[i-1]>1?'…':''}<button data-page="${n}" ${n===page?'aria-current="page"':''}>${n+1}</button>`).join('');
    for(const nav of [pager,footer]) {
      nav.hidden=pages<=1;
      if(nav.hidden) continue;
      nav.innerHTML=`<span class="caption">Страница ${page+1} / ${pages} · ${encode($('#audio-count').textContent)}</span>
        <button data-page="${page-1}" ${page===0?'disabled':''}>Назад</button>${buttons}
        <button data-page="${page+1}" ${page+1===pages?'disabled':''}>Дальше</button>`;
    }
  }

  function draw() {
    const grid=state===albums;
    const opened=index.find(item=>item.list.id===selected);
    musicTab.setAttribute('aria-pressed',String(state===music));
    listsTab.setAttribute('aria-pressed',String(state!==music));
    filter.placeholder=grid?'Плейлист, трек или тег':'Название или тег';
    filter.setAttribute('aria-label',filter.placeholder);
    filter.value=state.query;
    source.hidden=grid;
    for(const button of source.children) button.setAttribute('aria-pressed',String(button.dataset.source===state.source));
    sort.hidden=Boolean(opened);
    sort.setAttribute('aria-pressed',String(state.sorted));
    reset.hidden=!(state.query||state.source||state.sorted);
    lists.hidden=!grid;
    tracks.hidden=grid;
    detail.hidden=!opened;
    if(opened) {
      detail.innerHTML=`<button class="plain" data-list="back">← К плейлистам</button>
        <div class="album-title"><h2>${encode(opened.title)}</h2><span class="caption">${countLabel(opened.entries.length)}</span></div>
        <button class="button primary" data-list="play" ${opened.entries.length?'':'disabled'}>${icon('play')}С начала</button>
        <button class="button" data-list="edit">${icon('edit')}Изменить список</button>`;
    } else detail.replaceChildren();
    let rows=grid?index:opened?.entries??library.tracks;
    if(state.source) rows=rows.filter(t=>t.kind===state.source);
    if(state.sorted) rows=[...rows].sort((a,b)=>a.title.localeCompare(b.title,'ru',{numeric:true}));
    const size=grid?12:24;
    const result=catalogPage(rows,state.query,[],state.page,size);
    state.page=result.page;
    $('#audio-count').textContent=result.count ? (state.page*size+1)+'–'+Math.min((state.page+1)*size,result.count)+' из '+result.count : 'Найдено 0';
    pages(result);
    const empty=state.query||state.source?'Совпадений нет. Измените запрос или сбросьте фильтры.':
      grid?'Создайте первый плейлист и соберите музыку для игры.':opened?'Нажмите «Изменить список», чтобы добавить треки.':'Добавьте ссылку YouTube или импортируйте аудиофайл с устройства.';
    (grid?tracks:lists).replaceChildren();
    (grid?lists:tracks).innerHTML=result.tracks.map((item,i)=>grid?playlistCard(item):row(item,opened?opened.list.tracks.indexOf(item.id):state.page*size+i)).join('') ||
      `<div class="sound-empty">${icon(grid?'playlist':'music')}<p>${empty}</p></div>`;
  }

  function navigate(tab,id) {
    selected=id;
    state=tab;
    draw();
    $('#app-surface').scrollTop=document.scrollingElement.scrollTop=0;
  }
  musicTab.onclick=()=>navigate(music);
  listsTab.onclick=()=>navigate(albums);
  filter.oninput=()=>{state.query=filter.value;state.page=0;draw();};
  sort.onclick=()=>{state.sorted=!state.sorted;state.page=0;draw();};
  reset.onclick=()=>{Object.assign(state,fresh());draw();filter.focus();};
  screen.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button||busy()||!library) return;
    const {page,source:kind,tag,song,list}=button.dataset;
    if(page!==undefined) {
      state.page=Number(page);
      draw();
      pager.querySelector('[aria-current]')?.focus({preventScroll:true});
      $('#app-surface').scrollTop=document.scrollingElement.scrollTop=0;
    } else if(kind!==undefined) {
      state.source=kind;state.page=0;draw();
    } else if(tag!==undefined) {
      state.query=tag;state.page=0;draw();filter.focus();
    } else if(list) {
      const id=button.closest('[data-audio-playlist]')?.dataset.audioPlaylist??selected;
      const item=index.find(x=>x.list.id===id);
      if(list==='open') { navigate(fresh(),id);detail.querySelector('button').focus({preventScroll:true}); }
      if(list==='back') {
        navigate(albums);
        [...lists.children].find(el=>el.dataset.audioPlaylist===id)?.querySelector('button')?.focus();
      }
      if(list==='play') play(item.list.tracks,0,item.title);
      if(list==='edit') editPlaylist(item.list);
    } else if(song) {
      const id=button.closest('[data-audio-track]').dataset.audioTrack;
      const album=index.find(x=>x.list.id===selected)?.list;
      if(song==='edit') editTrack(byId.get(id));
      else if(album) play(album.tracks,album.tracks.indexOf(id),album.name);
      else play([id]);
    }
  });

  return {
    select(id) {
      if(activeId===id) return;
      activeId=id;
      for(const row of tracks.children) {
        if(id&&row.dataset.audioTrack===id) row.setAttribute('aria-current','true');
        else row.removeAttribute('aria-current');
      }
    },
    update(data,action) {
      library=data;
      byId=new Map(data.tracks.map(t=>[t.id,t]));
      index=data.playlists.map(list=>{
        const entries=list.tracks.map(id=>byId.get(id)).filter(Boolean);
        return {list,title:list.name,entries,tags:entries.flatMap(t=>[t.title,...t.tags])};
      });
      musicTab.querySelector('span').textContent=data.tracks.length;
      listsTab.querySelector('span').textContent=index.length;
      if(action?.type==='save-playlist'&&!action.id) return navigate(fresh(),index.at(-1).list.id);
      if(selected&&!index.some(x=>x.list.id===selected)) return navigate(albums);
      if(action?.type==='import-local'||action?.type==='add-youtube') {
        Object.assign(music,fresh(),{page:Math.floor((data.tracks.length-1)/24)});
        return navigate(music);
      }
      draw();
    }
  };
}
