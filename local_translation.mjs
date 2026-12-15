import {fork} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {ApiError} from './node_store.mjs';

export const localTranslation = () => Boolean((process.env.CHAT_TRANSLATION_GGUF ?? process.env.CHAT_TRANSLATION_KO_EN_GGUF) && process.env.CHAT_AI_ENABLED !== '0');
let worker;
const pending = [];
const failed = () => new ApiError(503,'TRANSLATION_UNAVAILABLE','번역을 사용할 수 없습니다.');

function start() {
  const script = fileURLToPath(new URL('./translation_worker.mjs',import.meta.url));
  const proc = fork(script, [], {stdio:['ignore','ignore','ignore','ipc'], execArgv:[]});
  function stop() {
    if (worker !== proc) return;
    closeLocalTranslation();
  }
  proc.on('error',stop); proc.on('close',stop);
  proc.on('message', result => {
    if (worker !== proc) return;
    const job = pending.shift();
    if (!job) return stop();
    clearTimeout(job.timer);
    try {
      if (result.error) throw job.failure();
      job.resolve(result);
    } catch { job.reject(job.failure()); }
  });
  return proc;
}

export function translateLocally(target,items) {
  return submit({target,items},failed);
}

export const localSummaryModel = 'local-qwen-summary-v5';
export const localSummary = () => localTranslation() && Boolean(process.env.CHAT_TRANSLATION_GGUF || !process.env.OPENAI_API_KEY);
export function summarizeLocally(target,sources) {
  return submit({task:'summary',target,items:sources.map(({author,body})=>({author,body}))},
    () => new ApiError(503,'SUMMARY_UNAVAILABLE','로컬 AI 요약을 완료하지 못했습니다. 다시 시도해 주세요.'));
}

function submit(request,failure) {
  if (pending.length >= 16) throw new ApiError(429,'AI_BUSY','AI가 다른 요청을 처리 중입니다.');
  worker ??= start();
  const proc = worker;
  return new Promise((resolve,reject) => {
    pending.push({resolve,reject,failure,timer:setTimeout(() => proc.kill(),120000)});
    proc.send(request, error => { if (error) proc.kill(); });
  });
}

export function closeLocalTranslation() {
  const proc = worker;
  worker = null;
  proc?.kill();
  for (const job of pending.splice(0)) { clearTimeout(job.timer); job.reject(job.failure()); }
}
