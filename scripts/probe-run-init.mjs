// node scripts/probe-run-init.mjs [data|file|remote]
import { electron, dir, root, run, markers } from './_probe_common.mjs';
import path from 'node:path';
import { existsSync } from 'node:fs';
const app = path.join(dir, '_probe_init.mjs'), mode = process.argv[2] || 'data', modes = [mode];
if (mode === 'data' && existsSync(path.join(root, 'dist/index.html'))) modes.push('file');
for (const m of modes) {
  const r = await run(electron, [app, m, '--no-sandbox', '--disable-gpu']);
  const found = markers(r.out);
  console.log(`\n===== mode=${m} (exit=${r.code} sig=${r.sig}) =====`);
  if (found.length) found.forEach(s => console.log('  ' + s)); else console.log('  (无 PROBE 标记 => 进程在 whenReady 前或首步原生崩)\n  stderr tail:\n' + r.err.slice(-1500));
}
console.log('\n判定: data 到 ALL_OK/ready-to-show 表示初始化正常；data 崩溃定位主进程步骤，file/remote 崩溃定位渲染侧。');
