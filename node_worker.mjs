import { createInterface } from 'node:readline';
import { dispatch } from './node_dm.mjs';
import { ApiError } from './node_store.mjs';

const requests = createInterface({ input: process.stdin, crlfDelay: Infinity });
requests.on('line', async line => {
  const [id, operation, args] = JSON.parse(line, (_key, value, context) =>
    typeof value === 'number' && !Number.isSafeInteger(value) ? BigInt(context.source) : value);
  let result;
  try {
    result = await dispatch(operation, args);
  } catch (error) {
    let { status = 500, code = 'NODE_BACKEND_ERROR', message } = error instanceof ApiError ? error : {};
    if ([5, 6].includes(error.errcode & 255)) {
      status = 503;
      code = 'DATABASE_BUSY';
    }
    result = [status, { error: { code, message: message ?? '잠시 후 다시 시도해 주세요.' } }];
  }
  process.stdout.write(JSON.stringify({ id, result }, (_key, value) =>
    typeof value === 'bigint' ? JSON.rawJSON(value.toString()) : value) + '\n');
});
