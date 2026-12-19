// Run layered Electron startup tests: node scripts/probe-launch.mjs
import { electron, dir, run } from './_probe_common.mjs';
import path from 'node:path';
const probe = path.join(dir, '_probe_app.cjs'), levels = ['base', 'sqlite', 'window'];
const base = ['--no-sandbox', '--disable-gpu'];
const sets = [
  ['disable-gpu (current)', base], ['swiftshader', [...base, '--use-angle=swiftshader', '--enable-unsafe-swiftshader']],
  ['in-process-gpu', [...base, '--in-process-gpu', '--disable-gpu-sandbox']],
  ['no-software-rasterizer', [...base, '--disable-software-rasterizer']], ['single-process', [...base, '--single-process']],
];
const rows = [];
for (const level of levels) for (const [name, flags] of sets) {
  const r = await run(electron, [probe, level, ...flags]);
  const markers = r.out.split('\n').map(s => s.trim()).filter(s => s.startsWith('PROBE:'));
  const ok = markers.length > 0 && !markers.some(s => s.includes('_ERR'));
  rows.push({ level, name, ok, code: r.code, sig: r.sig, markers, err: r.err });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${level.padEnd(6)} ${name.padEnd(24)} code=${r.code} sig=${r.sig}`);
  markers.forEach(m => console.log('  ' + m));
  if (!ok && r.err) console.log('  err: ' + r.err.slice(0, 240));
}
console.log('\n==== SUMMARY ====');
rows.forEach(r => console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.level} ${r.name}`));
for (const [label, level] of [['base 能起进程', 'base'], ['sqlite 可用', 'sqlite'], ['window 能建窗', 'window']]) {
  const found = rows.find(r => r.level === level && r.ok);
  console.log(label + ':', found ? '是 (' + found.name + ')' : '否');
}
