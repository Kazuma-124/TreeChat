// Minimal Electron window creation probe; HARDWARE_ACCELERATION=0 disables GPU.
process.argv[2] = 'window'; require('./_probe_basic.cjs');
