// Capture the real Electron entry's logs: node scripts/probe-real-out.mjs
import { electron, root, viteBin, withVite, run } from './_probe_common.mjs';
import { existsSync } from 'node:fs';
if (!existsSync(viteBin)) { console.log('ERROR: 找不到 vite:', viteBin); process.exit(1); }
try {
await withVite(async () => {
  console.log('等待 vite 127.0.0.1:5173 就绪...');
  const r = await run(electron, [root, '--no-sandbox', '--disable-gpu'], { timeout: 12000, stream: true });
  console.log(`\n================ 结果 ================\nsurvived(撑过12s未崩) = ${r.survived} exit=${r.code} sig=${r.sig}\nstdout 长度=${r.out.length} stderr 长度=${r.err.length}`);
  console.log(!r.out.trim() && !r.err.trim()
    ? '=> 真实入口在任何 JS 日志前崩溃，发生于 app.whenReady() 之前。'
    : '=> 查看上方输出，最后一条 [main:trace] 是崩溃前完成的步骤。');
});
} catch (e) { console.log('探针失败:', e.message); process.exitCode = 1; }
