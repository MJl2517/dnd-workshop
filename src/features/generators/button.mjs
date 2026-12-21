import {encode as e} from '../../renderer/ui/markup.mjs';

export const generatorButton=(kind,id,mapId)=>'<button type="button" class="button" data-gen-target="'+
  e(JSON.stringify({kind,id,mapId}))+'">Генераторы</button>';
