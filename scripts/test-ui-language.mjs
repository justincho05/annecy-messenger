import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../ui-language.js', import.meta.url), 'utf8').split('// Runs once,')[0];
const messages = JSON.parse(fs.readFileSync(new URL('../locales/en.json', import.meta.url), 'utf8'));
const context = vm.createContext({window:{messengerLocale:{language:'en',messages}}});
vm.runInContext(source, context);
assert.equal(vm.runInContext('uiText("저장")', context), 'Save');
assert.equal(vm.runInContext('uiText("Unknown interface message")', context), 'Unknown interface message');
assert.equal(vm.runInContext('uiText("toString")', context), 'toString');
// Placeholder values are opaque employee content, never recursively translated or expanded.
context.sample = '저장 <img onerror=alert(1)> $& {1}';
messages['{0} 직원 정보'] = 'Employee information: {0}';
assert.equal(vm.runInContext('uiText("{0} 직원 정보", sample)', context), 'Employee information: '+context.sample);
messages['항목 {0} · {1}'] = '{1} / {0}';
assert.equal(vm.runInContext('uiText("항목 {0} · {1}", "first", "second")', context), 'second / first');
assert.equal(vm.runInContext('uiText("빠진 값 {0}")', context), '빠진 값 {0}');
console.log('Interface formatting preserves employee content, placeholders and fallbacks.');
