import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {ApiError} from './node_store.mjs';

export const localTranslation = () => Boolean(process.env.CHAT_TRANSLATION_MODEL && process.env.CHAT_TRANSLATION_PYTHON && process.env.CHAT_AI_ENABLED !== '0');
let worker;
const pending = [];
const failed = () => new ApiError(503,'TRANSLATION_UNAVAILABLE','번역을 사용할 수 없습니다.');

function start() {
  // Node writes UTF-8 JSON even when Windows uses a legacy code page for pipes.
  const script = fileURLToPath(new URL('./local_translation.py',import.meta.url));
  const proc = spawn(process.env.CHAT_TRANSLATION_PYTHON, ['-X','utf8',script], {
    stdio:['pipe','pipe','ignore'], windowsHide:true
  });
  function stop() {
    if (worker !== proc) return;
    worker = null;
    proc.kill();
    for (const job of pending.splice(0)) { clearTimeout(job.timer); job.reject(failed()); }
  }
  proc.on('error',stop); proc.on('close',stop); proc.stdin.on('error',stop);
  createInterface({input:proc.stdout}).on('line', line => {
    if (worker !== proc) return;
    const job = pending.shift();
    if (!job) return stop();
    clearTimeout(job.timer);
    try {
      const result = JSON.parse(line);
      if (result.error) throw failed();
      job.resolve(result);
    } catch { job.reject(failed()); }
  });
  return proc;
}

export function translateLocally(target,items) {
  if (pending.length >= 16) throw new ApiError(429,'AI_BUSY','AI가 다른 요청을 처리 중입니다.');
  worker ??= start();
  const proc = worker;
  return new Promise((resolve,reject) => {
    pending.push({resolve,reject,timer:setTimeout(() => proc.kill(),120000)});
    proc.stdin.write(JSON.stringify({target,items})+'\n');
  });
}

export function closeLocalTranslation() { worker?.kill(); }
