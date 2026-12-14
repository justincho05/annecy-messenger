import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync, backup, constants } from 'node:sqlite';
import { db, transaction } from './node_store.mjs';

export const root = path.dirname(fileURLToPath(import.meta.url));
const read = name => fs.readFileSync(path.join(root,name),'utf8');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export function initialize() {
  const schema = read('schema.sql');
  const exists = (type,name) => db.prepare('SELECT 1 FROM sqlite_master WHERE type=? AND name=?').get(type,name);
  if (!exists('table','workspaces')) db.exec(schema);
  transaction(true, () => {
    db.exec(read('runtime_schema.sql'));
    for (const [type,name,drop,first,last] of [
      ['trigger','preserve_dm_kind','DROP TRIGGER IF EXISTS preserve_conversation_identity','CREATE TRIGGER preserve_conversation_identity','CREATE TRIGGER add_private_channel_creator'],
      ['table','channel_visibility_editors','DROP VIEW conversation_access','CREATE TABLE channel_visibility_editors','CREATE TRIGGER check_conversation_creator'],
      ['table','workspace_admins','DROP TRIGGER IF EXISTS check_invitation','CREATE TABLE workspace_admins','CREATE TRIGGER resolve_invitation_once']]) {
      if (!exists(type,name)) db.exec(drop+';'+schema.slice(schema.indexOf(first),schema.indexOf(last)));
    }
    const columns = db.prepare('PRAGMA table_info(employee_profiles)').all().map(r=>r.name);
    for (const field of ['department','portrait']) if (!columns.includes(field)) db.exec("ALTER TABLE employee_profiles ADD COLUMN "+field+" TEXT NOT NULL DEFAULT ''");
    db.exec(read('feature_schema.sql'));
    db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY,digest TEXT NOT NULL,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');
  });
  const numbers = new Set();
  for (const name of fs.readdirSync(path.join(root,'migrations')).filter(n=>n.endsWith('.sql')).sort()) {
    const number = name.slice(0,14);
    if (!/^\d{14}_[a-z][a-z0-9_]*\.sql$/.test(name) || numbers.has(number)) throw Error('잘못된 마이그레이션 번호: '+name);
    numbers.add(number);
    transaction(true, () => {
      const bytes = fs.readFileSync(path.join(root,'migrations',name));
      const digest = hash(bytes);
      const prior = db.prepare('SELECT digest FROM schema_migrations WHERE name=?').get(name);
      if (prior) {
        if (prior.digest!==digest) throw Error('적용된 마이그레이션이 변경되었습니다: '+name);
        return;
      }
      if (db.prepare('SELECT name FROM schema_migrations WHERE name>=?').get(name)) throw Error('마이그레이션 순서를 확인하세요: '+name);
      const denied = [constants.SQLITE_TRANSACTION,constants.SQLITE_SAVEPOINT,constants.SQLITE_ATTACH,constants.SQLITE_DETACH];
      db.setAuthorizer(action => denied.includes(action)?constants.SQLITE_DENY:constants.SQLITE_OK);
      try { db.exec(bytes.toString('utf8')); } finally { db.setAuthorizer(null); }
      db.prepare('INSERT INTO schema_migrations(name,digest) VALUES(?,?)').run(name,digest);
    });
  }
}

export function loadSettings() {
  const file = path.join(root,'.env.local');
  const stat = fs.lstatSync(file,{throwIfNoEntry:false});
  if (!stat?.isFile() || stat.size>65536) return;
  for (const line of fs.readFileSync(file,'utf8').split(/\r?\n/)) {
    const m = /^(?:export\s+)?(CHAT_TRANSLATION_KO_EN_GGUF|CHAT_TRANSLATION_MODEL|CHAT_TRANSLATION_PYTHON|OPENAI_API_KEY|CHAT_AI_MODEL|CHAT_AI_ENABLED|CHAT_AI_DAILY_REQUEST_LIMIT)\s*=\s*(.*)$/.exec(line.trim());
    if (m && !Object.hasOwn(process.env,m[1])) {
      const value = m[2].trim().replace(/^(['"])(.*)\1$/,'$2');
      if (value && !value.includes('\0')) process.env[m[1]] = value;
    }
  }
}

function version() {
  const digest = createHash('sha256');
  const scan = (dir) => {
    for (const item of fs.readdirSync(path.join(root,dir),{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name,'en'))) {
      const name = path.posix.join(dir,item.name);
      if (item.isDirectory() && (dir || ['assets','locales','migrations'].includes(name))) scan(name);
      else if (item.isFile() && (dir || /\.(mjs|js|html|sql|css)$/.test(name) || name==='package-lock.json')) digest.update(name).update(fs.readFileSync(path.join(root,name)));
    }
  };
  scan('');
  return digest.digest('hex').slice(0,12);
}
export function versionStatus() {
  const running = version();
  let available=running, checked=Date.now();
  return () => {
    if (Date.now()-checked>=5000) { available=version(); checked=Date.now(); }
    return {running,available,restart_required:running!==available};
  };
}
export async function backupDatabase(directory,keep=7) {
  fs.mkdirSync(directory,{recursive:true,mode:0o700});
  const name='messenger-backup-'+new Date().toISOString().replace(/[-:.]/g,'')+'-'+randomUUID()+'.sqlite3';
  const target=path.join(directory,name), partial=target+'.partial';
  try {
    await backup(db,partial);
    const check=new DatabaseSync(partial,{readOnly:true});
    try { if (check.prepare('PRAGMA quick_check').get().quick_check!=='ok') throw Error('백업 무결성 오류'); }
    finally { check.close(); }
    fs.chmodSync(partial,0o600);
    fs.renameSync(partial,target);
    const old=fs.readdirSync(directory).filter(n=>/^messenger-backup-[\dTZ-]+(?:-[\da-f-]+)?\.sqlite3$/.test(n)).sort().reverse();
    for (const file of old.slice(Math.max(1,keep))) fs.unlinkSync(path.join(directory,file));
    return target;
  } finally { fs.rmSync(partial,{force:true}); }
}
export function startBackups() {
  if (process.env.CHAT_BACKUP_ENABLED==='0') return;
  const directory=process.env.CHAT_BACKUP_DIR || path.join(path.dirname(db.location()),'backups');
  let busy=false;
  async function run() {
    if (busy) return;
    busy=true;
    try { await backupDatabase(directory,Number(process.env.CHAT_BACKUP_KEEP)||7); }
    catch { console.error('대화 자동 백업 실패'); }
    finally { busy=false; }
  }
  void run();
  return setInterval(run, Math.max(60,Number(process.env.CHAT_BACKUP_INTERVAL_SECONDS)||86400)*1000).unref();
}
