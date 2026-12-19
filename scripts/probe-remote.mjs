// Start Vite and compare renderer GPU flags: node scripts/probe-remote.mjs
import { electron, dir, viteBin, withVite, run, markers } from './_probe_common.mjs';
import path from 'node:path';
import { existsSync } from 'node:fs';
if (!existsSync(viteBin)) { console.log('ERROR: 找不到 vite:', viteBin); process.exit(1); }
const app = path.join(dir, '_probe_init.mjs');
const sets = [['A1 vulkan', '--no-sandbox --use-angle=vulkan --enable-unsafe-swiftshader'], ['A2 gl', '--no-sandbox --use-angle=gl'],
  ['B1 swiftshader', '--no-sandbox --disable-gpu --use-angle=swiftshader --enable-unsafe-swiftshader'],
  ['B2 in-process', '--no-sandbox --disable-gpu --in-process-gpu --disable-gpu-sandbox'], ['C baseline', '--no-sandbox --disable-gpu']];
try { await withVite(async () => {
  console.log('等待 vite 127.0.0.1:5173 就绪...');
  for (const [name, flags] of sets) {
    const r = await run(electron, [app, 'remote', ...flags.split(' ')], { timeout: 30000 });
    const found = markers(r.out), crashed = found.some(s => s.includes('RENDERER_CRASHED'));
    const failed = found.some(s => s.includes('FAIL_LOAD')), ok = found.includes('PROBE:ALL_OK');
    console.log(`===== [${name}] exit=${r.code} sig=${r.sig} =====`); found.forEach(s => console.log('  ' + s));
    if (!found.length) console.log('  (无 PROBE 标记 => 原生崩溃) ' + r.err.slice(-800));
    console.log('  ->', ok && !crashed ? 'PASS(窗口+渲染稳定 OK) ★ 可固化' : crashed ? '渲染进程崩(白屏)' : failed ? '页面加载失败' : '进程级崩或超时');
  }
}); } catch (e) { console.log('探针失败:', e.message); process.exitCode = 1; }
console.log('判定: 标记 ★ 的参数可固化进 run-electron.mjs + main.js');
