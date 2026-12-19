# powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\diag-electron.ps1
# ASCII output keeps BOM-less UTF-8 readable in Windows PowerShell 5.1.
$ErrorActionPreference = 'Continue'
$exe = Join-Path $PSScriptRoot '..\node_modules\electron\dist\electron.exe'
$root = Split-Path -Parent $PSScriptRoot
function Show($label, $value) { "{0,-26} = {1}" -f $label, $value }
Write-Output '===== [1] ENVIRONMENT ====='
Show 'exe' $exe; Show 'exe exists' (Test-Path $exe)
Show 'ELECTRON_RUN_AS_NODE' "[$env:ELECTRON_RUN_AS_NODE]"; Show 'NODE_OPTIONS' "[$env:NODE_OPTIONS]"; Show 'DISPLAY' "[$env:DISPLAY]"
Write-Output '===== [2] MACHINE ====='
try { $c = Get-CimInstance Win32_Processor | Select-Object -First 1; Show 'CPU' $c.Name; Show 'CPU cores' $c.NumberOfCores } catch { Write-Output "CPU query failed: $($_.Exception.Message)" }
try { $o = Get-CimInstance Win32_OperatingSystem; Show 'OS' "$($o.Caption) build=$($o.BuildNumber) ver=$($o.Version)" } catch { Write-Output "OS query failed: $($_.Exception.Message)" }
try { Show 'RAM(GB)' ('{0:N1}' -f ((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)) } catch {}; try { Show 'GPU' ((Get-CimInstance Win32_VideoController | ForEach-Object Name) -join ' | ') } catch {}
Write-Output '===== [3] CONTROL TEST: other Electron ====='
$vscode = 'H:\develop\tools\Microsoft VS Code\Code.exe'
if (Test-Path $vscode) {
  $saved = $env:ELECTRON_RUN_AS_NODE; Remove-Item Env:\ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
  $r = & $vscode --version 2>&1 | Out-String; Show 'vscode exit' $LASTEXITCODE; Write-Output "vscode out: $($r.Trim())"
  if ($saved) { $env:ELECTRON_RUN_AS_NODE = $saved }
} else { Write-Output "vscode not found at $vscode" }
Write-Output '===== [4] ELECTRON WITH CLEAN ENV ====='
$saveRun = $env:ELECTRON_RUN_AS_NODE; $saveOpt = $env:NODE_OPTIONS
Remove-Item Env:\ELECTRON_RUN_AS_NODE, Env:\NODE_OPTIONS -ErrorAction SilentlyContinue
foreach ($args in @(@('--version'), @('--version', '--no-sandbox', '--disable-gpu'))) { $r = & $exe @args 2>&1 | Out-String; Show 'Electron exit' $LASTEXITCODE; Write-Output "out: $($r.Trim())" }
Push-Location $root
$r = & $exe . --no-sandbox 2>&1 | Out-String; Show 'electron app exit' $LASTEXITCODE; Pop-Location
Write-Output "out(first 1500 chars): $($r.Trim().Substring(0, [Math]::Min(1500, $r.Trim().Length)))"
if ($saveRun) { $env:ELECTRON_RUN_AS_NODE = $saveRun }; if ($saveOpt) { $env:NODE_OPTIONS = $saveOpt }
Write-Output '===== [5] CRASH EVIDENCE ====='
$dumps = "$env:LOCALAPPDATA\CrashDumps"
if (Test-Path $dumps) { Get-ChildItem $dumps -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 5 | ForEach-Object { "  $($_.LastWriteTime)  $($_.Name)  $($_.Length)" } } else { Write-Output "no CrashDumps dir: $dumps" }
try { Get-WinEvent -FilterHashtable @{ LogName='Application'; Id=1000,1001; StartTime=(Get-Date).AddHours(-3) } -ErrorAction Stop | Sort-Object TimeCreated -Descending | Select-Object -First 5 | ForEach-Object { "--- $($_.TimeCreated)`n$($_.Message)" } } catch { Write-Output "WinEvent query failed: $($_.Exception.Message)" }
Write-Output '===== [6] DIST INVENTORY ====='
Get-ChildItem (Join-Path $root 'node_modules\electron\dist') -File | ForEach-Object { '  {0,12}  {1}' -f $_.Length, $_.Name }
Write-Output '===== DONE ====='
