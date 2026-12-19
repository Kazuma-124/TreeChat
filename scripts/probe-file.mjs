// Compare directory and explicit-file Electron entry: node scripts/probe-file.mjs
import { electron, root, viteBin, withVite, run } from './_probe_common.mjs';
import path from 'node:path';
import { existsSync } from 'node:fs';
const main = path.join(root, 'dist-electron/electron/main.js');
if (!existsSync(viteBin) || !existsSync(main)) { console.log('ERROR: 找不到 vite 或 main.js'); process.exit(1); }
async function test(label, entry) {
  console.log(`\n##### [${label}] electron ${path.relative(root, entry) || '.'} #####`);
  const r = await run(electron, [entry, '--no-sandbox', '--disable-gpu'], { timeout: 12000, stream: true });
  console.log(`[${label}] survived=${r.survived} exit=${r.code} stdoutLen=${r.out.length} stderrLen=${r.err.length}`);
  const trace = r.out.split('\n').filter(s => s.includes('[main:')).map(s => s.trim()).filter(Boolean);
  console.log(trace.length ? `[${label}] 见到的标记: ${trace.join(' | ')}` : `[${label}] 无 [main:trace] 标记 => 崩溃在 app.whenReady 之前`);
  return r;
}
try { await withVite(async () => {
  console.log('等待 vite 127.0.0.1:5173 就绪...');
  const a = await test('A 目录方式', root), b = await test('B 显式文件', main);
  console.log('\n================ 结论 ================');
  console.log(`A(目录 .) 存活=${a.survived}  B(显式文件) 存活=${b.survived}`);
  console.log(a.survived === false && b.survived ? '=> 仅 electron . 原生崩，显式文件方式正常。' : !a.survived && !b.survived ? '=> 两种方式都崩，继续检查 main.js 或系统环境。' : '=> 结果出乎预期，按上方标记判断。');
}); } catch (e) { console.log('探针失败:', e.message); process.exitCode = 1; }
