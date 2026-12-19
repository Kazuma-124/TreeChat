// Check the real Electron entry under GPU flags: node scripts/probe-real.mjs
import { electron, root, viteBin, withVite, run } from './_probe_common.mjs';
import { existsSync } from 'node:fs';
if (!existsSync(viteBin)) { console.log('ERROR: 找不到 vite:', viteBin); process.exit(1); }
const sets = [['CURRENT', '--no-sandbox --disable-gpu'], ['A1 vulkan', '--no-sandbox --use-angle=vulkan --enable-unsafe-swiftshader'],
  ['B1 swiftshader', '--no-sandbox --disable-gpu --use-angle=swiftshader --enable-unsafe-swiftshader'],
  ['B2 in-process', '--no-sandbox --disable-gpu --in-process-gpu --disable-gpu-sandbox'],
  ['D GPU off', '--no-sandbox --disable-gpu --disable-gpu-compositing --disable-gpu-sandbox --in-process-gpu']];
try {
await withVite(async () => {
  console.log('等待 vite 127.0.0.1:5173 就绪...');
  for (const [name, flags] of sets) {
    const r = await run(electron, [root, ...flags.split(' ')], { timeout: 10000 });
    console.log(`===== [${name}] flags=${flags} =====\n  ${r.survived ? '★ 存活(10s 内未崩) — 可固化' : `崩 exit=${r.code} sig=${r.sig}`}`);
    if (!r.survived && r.err) console.log('  stderr tail:\n' + r.err.slice(-600));
  }
});
} catch (e) { console.log('探针失败:', e.message); process.exitCode = 1; }
console.log('判定: 存活参数可固化进 scripts/run-electron.mjs；全崩则检查系统环境。');
