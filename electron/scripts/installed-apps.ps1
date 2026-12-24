# 枚举开始菜单里的应用快捷方式，输出 "快捷方式名|目标 exe 路径"
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$sh = New-Object -ComObject WScript.Shell
$dirs = @(
  (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs'),
  (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs')
)

foreach ($d in $dirs) {
  if (-not (Test-Path $d)) { continue }
  Get-ChildItem -Path $d -Recurse -Filter *.lnk -ErrorAction SilentlyContinue | ForEach-Object {
    try {
      $s = $sh.CreateShortcut($_.FullName)
      $t = $s.TargetPath
      if ($t -and $t.ToLower().EndsWith('.exe')) {
        [Console]::Out.WriteLine($_.BaseName + '|' + $t)
      }
    } catch {}
  }
}
