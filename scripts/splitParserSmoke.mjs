import { parseSplit } from '../dist-electron/electron/services/splitParser.js';
import { assert } from './smokeHelpers.mjs';

const no = parseSplit('{"split": false}');
assert(no.split === false && !no.error, 'split=false → 不切分');
const valid = parseSplit('{"split":true,"pairs":[{"input":"A","reply":"RA","resources":[0,2]},{"input":"B","reply":"RB"}]}', 3);
assert(valid.split === true && valid.pairs.length === 2, 'split=true 两对 → 切分');
assert(JSON.stringify(valid.pairs[0].resources) === '[0,2]', 'pairs[0].resources 保留有效索引');
assert(JSON.stringify(valid.pairs[1].resources) === '[]', 'pairs[1] 缺省 resources → 空数组');
const filtered = parseSplit('{"split":true,"pairs":[{"input":"A","reply":"R","resources":[0,0,9,-1,1.5,"x"]},{"input":"B","reply":"R"}]}', 2);
assert(JSON.stringify(filtered.pairs[0].resources) === '[0]', '越界/非整数/重复索引全部丢弃');

for (const [input, check, label] of [
  ['{"split":true,"pairs":[{"input":"A","reply":"R"}]}', /pairs/, 'split=true 但 pairs 1 个'],
  ['{split: true}', /JSON/, '非法 JSON'],
  ['', '第二轮无输出', '空输出'],
  ['{"pairs":[]}', /split/, '缺 split 字段'],
  ['{"split":true,"pairs":[{"input":"A","reply":"R"},{"input":5,"reply":"R"}]}', null, 'pairs 元素 input 非字符串'],
]) {
  const result = parseSplit(input);
  const matches = typeof check === 'string' ? result.error === check : !check || check.test(result.error ?? '');
  assert(result.split === false && matches, `${label} → 回退`);
}
