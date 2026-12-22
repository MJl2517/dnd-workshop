import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { loadOrMigrate } from './migrations.mjs';

export function openDatabase(dataDir) {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'workshop.sqlite'));
  try {
    db.exec('PRAGMA synchronous = FULL');
    const state = loadOrMigrate(db);
    const writeState = db.prepare('UPDATE workshop_state SET value = ? WHERE id = 1');
    const readCover = db.prepare('SELECT image FROM context_covers WHERE level = ? AND entity_id = ?');
    const readCoverThumb = db.prepare('SELECT thumbnail FROM context_covers WHERE level = ? AND entity_id = ?');
    const findSheetLink = db.prepare('SELECT id FROM ttg_sheet_links WHERE campaign_id = ? AND url = ?');
    const writeTime = db.prepare(`
      INSERT INTO tracked_time (campaign_id, mode, milliseconds) VALUES (?, ?, ?)
      ON CONFLICT(campaign_id, mode) DO UPDATE SET milliseconds = excluded.milliseconds
    `);
    return {
      state,
      saveState(state, importedSheet, portrait, combatPortraits = [], images=[], removal) {
        if (!removal && !importedSheet && !portrait && !combatPortraits.length && !images.length) return writeState.run(JSON.stringify(state));
        // The portrait and its card, or the TTG link and its character, commit together.
        db.exec('BEGIN IMMEDIATE');
        try {
          // Keep the hierarchy and its separately stored records in the same transaction.
          if(removal?.type==='remove-context'){
            const {level,id}=removal;
            db.prepare('DELETE FROM context_covers WHERE level=? AND entity_id=?').run(level,id);
            db.prepare('DELETE FROM stock WHERE scope=? AND owner_id=?').run(level,id);
            for(const npc of removal.npcs) db.prepare('DELETE FROM npc_portraits WHERE npc_id=?').run(npc.id);
            if(level==='campaign'){
              db.prepare('DELETE FROM room_private WHERE account IN (SELECT id FROM room_accounts WHERE campaign=?)').run(id);
              db.prepare('DELETE FROM room_accounts WHERE campaign=?').run(id);
              db.prepare('DELETE FROM room_detached WHERE campaign=?').run(id);
              db.prepare('DELETE FROM room_entries WHERE campaign=?').run(id);
              db.prepare('DELETE FROM tracked_time WHERE campaign_id=?').run(id);
              db.prepare('DELETE FROM ttg_sheet_links WHERE campaign_id=?').run(id);
            }
          }
          if(removal?.type==='remove-link'){
            const result=db.prepare('DELETE FROM ttg_sheet_links WHERE id=? AND campaign_id=?').run(removal.id,removal.campaignId);
            if(!result.changes) throw new Error('Ссылка не найдена в этой кампании.');
          }
          if (importedSheet) {
            const { campaignId, url, member } = importedSheet;
            db.prepare(`
              INSERT INTO ttg_sheet_links (campaign_id, name, url) VALUES (?, ?, ?)
              ON CONFLICT(campaign_id, url) DO NOTHING
            `).run(campaignId, member.name.slice(0, 80), url);
            member.ttgLinkId = findSheetLink.get(campaignId, url).id;
          }
          if (portrait?.bytes) {
            db.prepare('INSERT OR REPLACE INTO npc_portraits VALUES (?, ?, ?)')
              .run(portrait.id, portrait.bytes.image, portrait.bytes.thumbnail);
          } else if (portrait) db.prepare('DELETE FROM npc_portraits WHERE npc_id = ?').run(portrait.id);
          if (combatPortraits.length) {
            const insert = db.prepare('INSERT OR IGNORE INTO combat_portraits VALUES (?, ?)');
            for (const { id, bytes } of combatPortraits) insert.run(id, bytes);
          }
          // The card and its imported art must either both persist or both roll back.
          for(const image of images) this.addStock(image);
          writeState.run(JSON.stringify(state));
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
      accounts: campaign=>db.prepare('SELECT * FROM room_accounts WHERE campaign=? ORDER BY rowid').all(campaign),
      addAccount: (id,campaign,name)=>db.prepare('INSERT INTO room_accounts VALUES (?,?,?,1)').run(id,campaign,name),
      enableAccount: (id,campaign,enabled)=>db.prepare('UPDATE room_accounts SET active=? WHERE id=? AND campaign=?').run(Number(enabled),id,campaign),
      removeAccount(id,campaign) {
        db.exec('BEGIN IMMEDIATE');
        try {
          const removed=db.prepare('DELETE FROM room_accounts WHERE id=? AND campaign=? AND active=0 RETURNING name').get(id,campaign);
          if(!removed) throw new Error('Сначала закройте доступ игроку.');
          db.prepare('INSERT INTO room_detached (id,campaign,author,body) SELECT id,?,?,body FROM room_private WHERE account=?')
            .run(campaign,removed.name,id);
          db.prepare('DELETE FROM room_private WHERE account=?').run(id);
          db.exec('COMMIT');
        } catch(error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
      privateEntries: account=>db.prepare('SELECT id,body FROM room_private WHERE account=? ORDER BY rowid DESC').all(account),
      playerNotes: campaign=>db.prepare(`
        SELECT e.id,e.body,e.author,0 AS personal,a.id IS NULL AS detached,e.rowid AS seq
        FROM room_entries e LEFT JOIN room_accounts a ON a.id=e.hero AND a.campaign=e.campaign WHERE e.campaign=?
        UNION ALL
        SELECT p.id,p.body,a.name,1,0,p.rowid
        FROM room_private p JOIN room_accounts a ON p.account=a.id WHERE a.campaign=?
        UNION ALL
        SELECT id,body,author,1,1,rowid FROM room_detached WHERE campaign=?
        ORDER BY personal,seq DESC`).all(campaign,campaign,campaign).map(row=>({...row,personal:!!row.personal,detached:!!row.detached})),
      changePlayerNote(campaign,{id,previous,personal,detached,body,type}) {
        // Check the previous text in the write itself. A phone may have edited it meanwhile.
        const attached=personal&&!detached;
        const table=attached?'room_private':personal?'room_detached':'room_entries';
        const owner=attached?'account':'NULL';
        const scope=attached?'account IN (SELECT id FROM room_accounts WHERE campaign=?)':'campaign=?';
        const edit=type==='notes-edit';
        const sql=(edit?'UPDATE '+table+' SET body=?':'DELETE FROM '+table)
          +' WHERE '+scope+' AND id=? AND body=? RETURNING '+owner+' AS account';
        const changed=db.prepare(sql).get(...(edit?[body]:[]),campaign,id,previous);
        if(!changed)throw Error('Запись изменена или удалена. Вернитесь к списку и проверьте актуальную версию.');
        return changed.account;
      },
      savePrivate: (id,account,body)=>db.prepare('INSERT OR REPLACE INTO room_private VALUES (?,?,?)').run(id,account,body),
      deletePrivate: (id,account)=>db.prepare('DELETE FROM room_private WHERE id=? AND account=?').run(id,account),
      roomEntries: campaign=>db.prepare('SELECT * FROM room_entries WHERE campaign=? ORDER BY rowid DESC').all(campaign),
      writeEntry: (id,campaign,hero,author,body)=>db.prepare(
        'INSERT OR REPLACE INTO room_entries VALUES (?,?,?,?,?)'
      ).run(id,campaign,hero,author,body),
      removeEntry: (id,campaign,hero)=>db.prepare(
        'DELETE FROM room_entries WHERE id=? AND campaign=? AND hero=?'
      ).run(id,campaign,hero),
      combatPortrait: id => db.prepare('SELECT image FROM combat_portraits WHERE id = ?').get(id)?.image,
      readNpcPortrait: (id, thumbnail) => db.prepare(
        thumbnail ? 'SELECT thumbnail AS bytes FROM npc_portraits WHERE npc_id = ?' :
          'SELECT image AS bytes FROM npc_portraits WHERE npc_id = ?'
      ).get(id)?.bytes,
      stockItems: (settingId, campaignId) => db.prepare(`
        SELECT id, scope, name, category, tags FROM stock
        WHERE (scope = 'setting' AND owner_id = ?) OR (scope = 'campaign' AND owner_id = ?)
        ORDER BY rowid
      `).all(settingId, campaignId).map(row => ({ ...row, tags: JSON.parse(row.tags) })),
      stockItem: (id, settingId, campaignId) => db.prepare(`
        SELECT id, scope FROM stock
        WHERE id = ? AND ((scope = 'setting' AND owner_id = ?) OR (scope = 'campaign' AND owner_id = ?))
      `).get(id, settingId, campaignId),
      stockImage: (id, thumbnail) => db.prepare(thumbnail ? 'SELECT thumbnail AS bytes FROM stock WHERE id = ?' :
        'SELECT image AS bytes FROM stock WHERE id = ?').get(id)?.bytes,
      addStock: ({ id, scope, owner, name, category, tags, image, thumbnail }) => db.prepare(
        'INSERT INTO stock VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(id, scope, owner, name, category, JSON.stringify(tags), image, thumbnail),
      updateStock: (id, name, category, tags) => db.prepare('UPDATE stock SET name = ?, category = ?, tags = ? WHERE id = ?')
        .run(name, category, JSON.stringify(tags), id),
      removeStock: id => db.prepare('DELETE FROM stock WHERE id = ?').run(id),
      readArt: slot => db.prepare('SELECT value FROM art WHERE slot = ?').get(slot)?.value,
      saveArt: (slot, filename) => db.prepare('INSERT OR REPLACE INTO art VALUES (?, ?)').run(slot, filename),
      clearArt: slot => db.prepare('DELETE FROM art WHERE slot = ?').run(slot),
      readAudio: () => JSON.parse(db.prepare('SELECT value FROM audio_library WHERE id = 1').get()?.value ?? 'null'),
      saveAudio: value => db.prepare('INSERT OR REPLACE INTO audio_library VALUES (1, ?)').run(JSON.stringify(value)),
      youtubeThumbnails: cutoff => db.prepare('SELECT track_id AS id, fetched_at AS fetchedAt FROM audio_youtube_thumbnails WHERE fetched_at > ?').all(cutoff),
      readYoutubeThumbnail: (id, cutoff) => db.prepare('SELECT image FROM audio_youtube_thumbnails WHERE track_id = ? AND fetched_at > ?').get(id, cutoff)?.image,
      saveYoutubeThumbnail: (id, image, fetchedAt) => db.prepare('INSERT OR REPLACE INTO audio_youtube_thumbnails VALUES (?, ?, ?)').run(id, image, fetchedAt),
      clearYoutubeThumbnail: id => db.prepare('DELETE FROM audio_youtube_thumbnails WHERE track_id = ?').run(id),
      expireYoutubeThumbnails: cutoff => db.prepare('DELETE FROM audio_youtube_thumbnails WHERE fetched_at <= ?').run(cutoff),
      audioCovers: () => db.prepare('SELECT track_id AS id, image FROM audio_covers').all(),
      saveAudioCover: (id, bytes) => db.prepare('INSERT OR REPLACE INTO audio_covers VALUES (?, ?)').run(id, bytes),
      clearAudioCover: id => db.prepare('DELETE FROM audio_covers WHERE track_id = ?').run(id),
      readCover: (level, id, thumbnail) => {
        const row = (thumbnail ? readCoverThumb : readCover).get(level, id);
        return thumbnail ? row?.thumbnail : row?.image;
      },
      saveCover: (level, id, { image, thumbnail }) => db.prepare(`
        INSERT OR REPLACE INTO context_covers (level, entity_id, image, thumbnail) VALUES (?, ?, ?, ?)
      `).run(level, id, image, thumbnail),
      clearCover: (level, id) => db.prepare('DELETE FROM context_covers WHERE level = ? AND entity_id = ?').run(level, id),
      readProfile: () => db.prepare('SELECT display_name FROM local_profile WHERE id = 1').get()?.display_name ?? '',
      saveProfile: name => db.prepare('INSERT OR REPLACE INTO local_profile VALUES (1, ?)').run(name),
      readSheetLinks: campaignId => db.prepare('SELECT id, name FROM ttg_sheet_links WHERE campaign_id = ? ORDER BY id').all(campaignId),
      findSheetLinkId: (campaignId, url) => findSheetLink.get(campaignId, url)?.id,
      saveSheetLink: (campaignId, name, url) => db.prepare(`
        INSERT INTO ttg_sheet_links (campaign_id, name, url) VALUES (?, ?, ?)
        ON CONFLICT(campaign_id, url) DO UPDATE SET name = excluded.name
      `).run(campaignId, name, url),
      readSheetUrl: (campaignId, id) =>
        db.prepare('SELECT url FROM ttg_sheet_links WHERE campaign_id = ? AND id = ?').get(campaignId, id)?.url,
      readTime: () => db.prepare('SELECT campaign_id AS campaignId, mode, milliseconds FROM tracked_time').all(),
      saveTime(entries) {
        db.exec('BEGIN IMMEDIATE');
        try {
          for (const { campaignId, mode, milliseconds } of entries) writeTime.run(campaignId, mode, milliseconds);
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
      close: () => db.close()
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
