import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase} from '../src/storage/database.mjs';

test('Одинаковые имена в разных кампаниях не дают доступа к записям соседней группы',()=>{
  const dir=mkdtempSync(join(tmpdir(),'notes-'));
  const db=openDatabase(dir);
  try{
    for(const campaign of ['a','b']){
      db.addAccount(campaign,campaign,'Аня');
      db.savePrivate(campaign,campaign,'Тайна');
      db.writeEntry(campaign,campaign,campaign,'Аня','Мост');
    }
    db.enableAccount('a','a',false);
    db.removeAccount('a','a');
    assert.deepEqual(db.privateEntries('a'),[]);
    const notes=db.playerNotes('a');
    assert.equal(notes.length,2);
    for(const row of notes){
      assert.equal(row.detached,true);
      const action={...row,previous:row.body,type:'notes-delete'};
      assert.throws(()=>db.changePlayerNote('b',action),/изменена/);
      db.changePlayerNote('a',action);
      assert.throws(()=>db.changePlayerNote('a',action),/изменена/);
    }
    assert.equal(db.playerNotes('a').length,0);
    assert.equal(db.playerNotes('b').length,2);
  }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
