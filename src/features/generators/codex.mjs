import {mkdtemp,readFile,writeFile,rm,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {artPermissions,chatGptLogin,completed,installedCodex,runProcess} from '../pointcrawl/codex-process.mjs';
import {dice,readTable} from './model.mjs';

const string={type:'string'};
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const schema=object({title:string,rows:{type:'array',items:object({range:string,description:string})}});

export async function generateTable({prompt,formula},signal,run=runProcess,locate=installedCodex) {
  const shape=dice(formula);
  if(typeof prompt!=='string'||!prompt.trim()||prompt.length>4000) throw Error('Опишите задачу для Codex (до 4000 знаков).');
  const stdin=['Создай на русском языке таблицу для настольной игры. Используй только текст запроса, без инструментов и файлов.',
      'Формула '+shape.formula+'. Покрой каждую целую сумму от '+shape.min+' до '+shape.max+' включительно ровно один раз.',
      'title до 120 символов. От 1 до 300 строк. range — число или диапазон, например 1-3. description до 3000 символов.',
      JSON.stringify({prompt})].join('\n');
  const data=await generateJson({stdin,schema},signal,run,locate);
  return readTable({title:data?.title,formula:shape.formula,rows:data?.rows});
}

export async function generateJson({stdin,schema},signal,run=runProcess,locate=installedCodex){
  const exe=await locate();
  if(!exe) throw Error('Не найден Codex CLI. Установите его и войдите через ChatGPT.');
  const cwd=await mkdtemp(join(tmpdir(),'workshop-table-'));
  const locked=['-c','forced_login_method="chatgpt"','-c','model_provider="openai"'];
  try {
    const status=await run(exe,[...locked,'login','status'],{cwd,signal,timeout:10000});
    if(!chatGptLogin(status)) throw Error('Войдите в Codex CLI через ChatGPT.');
    await writeFile(join(cwd,'schema.json'),JSON.stringify(schema));
    const args=['--ask-for-approval','never',...locked,...artPermissions(),'exec','--ignore-user-config','--ignore-rules',
      '--skip-git-repo-check','--ephemeral','--json','--color','never','--disable','plugins','--disable','apps',
      '--disable','hooks','--disable','shell_tool','--disable','unified_exec','--disable','image_generation','--cd',cwd,
      '--output-schema',join(cwd,'schema.json'),'--output-last-message',join(cwd,'result.json'),'-'];
    const result=await run(exe,args,{cwd,signal,stdin});
    const file=join(cwd,'result.json');
    if(!completed(result)||(await stat(file).catch(()=>null))?.size>4000000) throw Error('Codex не завершил генерацию.');
    let data;
    try {data=JSON.parse(await readFile(file,'utf8'));} catch {throw Error('Codex вернул некорректный JSON.');}
    return data;
  } finally {await rm(cwd,{recursive:true,force:true});}
}

export function generatorJob(window) {
  let job;
  window.once('closed',()=>job?.abort());
  return async action=>{
    if(action?.op==='cancel'){job?.abort();return;}
    if(!['create','monster'].includes(action?.op)||job) throw Error('Дождитесь окончания генерации.');
    job=new AbortController();
    try {
      if(action.op==='monster'){
        const {generateMonster}=await import('../bestiary/codex.mjs');
        return await generateMonster(action,job.signal,generateJson);
      }
      return await generateTable(action,job.signal);
    }
    finally {job=null;}
  };
}
