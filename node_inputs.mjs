import { ApiError } from './node_store.mjs';
export const maxId=9223372036854775807n;
export const json = value => JSON.stringify(value,(_key,x)=>typeof x==='bigint'?JSON.rawJSON(String(x)):x);
export const parse = text => JSON.parse(text,(_k,x,ctx)=>typeof x==='number' && Number.isInteger(x) && !Number.isSafeInteger(x) && /^-?\d+$/.test(ctx.source)?BigInt(ctx.source):x);
export function invalid(message='요청 필드를 확인하세요.') { throw new ApiError(422,'VALIDATION_ERROR',message); }
export function fields(data,...names) {
  if (!data || typeof data!=='object' || Array.isArray(data) || Object.keys(data).length!==names.length || names.some(k=>!Object.hasOwn(data,k))) invalid();
  return data;
}
export const length = s=>[...s].length;
export function id(value) {
  if ((!Number.isSafeInteger(value) && typeof value!=='bigint') || value<1 || value>maxId) invalid('번호를 확인하세요.');
  return BigInt(value);
}
export function numberParam(value, allowZero=false) {
  if (typeof value!=='string' || !(allowZero?/^\d{1,19}$/:/^[1-9]\d{0,18}$/).test(value) || BigInt(value)>maxId) invalid('조회 위치를 확인하세요.');
  const n=BigInt(value);
  return n<=Number.MAX_SAFE_INTEGER?Number(n):n;
}
export function options(query,allowed) {
  const result=Object.create(null);
  for(const [k,v] of query) {
    if(!allowed.includes(k) || Object.hasOwn(result,k)) invalid('조회 조건을 확인하세요.');
    result[k]=v;
  }
  return result;
}
export function noteData(data,uid,hasFiles) {
  fields(data,'body','key','recipients');
  const {body,key,recipients}=data;
  if(typeof body!=='string' || (!body.trim()&&!hasFiles) || length(body)>4000 || typeof key!=='string' || !key || length(key)>128 || !Array.isArray(recipients) || !recipients.length) invalid('쪽지와 받는 직원을 확인하세요.');
  const targets=[...new Set(recipients.map(id))];
  if(targets.includes(BigInt(uid))) invalid('다른 직원을 선택하세요.');
  return {body:body.trim()?body:'첨부 파일',key,recipients:targets};
}
