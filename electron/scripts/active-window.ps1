# 前台窗口采样器：每 2 秒输出一行 "pid|进程名|空闲秒数|窗口标题"
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;

[StructLayout(LayoutKind.Sequential)]
public struct LASTINPUTINFO {
  public uint cbSize;
  public uint dwTime;
}

public class FgWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);
  [DllImport("kernel32.dll")] public static extern uint GetTickCount();
}
"@

while ($true) {
  $h = [FgWin]::GetForegroundWindow()
  $procId = 0
  [void][FgWin]::GetWindowThreadProcessId($h, [ref]$procId)

  $title = ''
  if ($h -ne [IntPtr]::Zero) {
    $sb = New-Object System.Text.StringBuilder 512
    [void][FgWin]::GetWindowTextW($h, $sb, 512)
    $title = $sb.ToString() -replace "`r|`n|\|", ' '
  }

  $name = ''
  if ($procId -gt 0) {
    $p = Get-Process -Id $procId
    if ($p) { $name = $p.ProcessName }
  }

  $li = New-Object LASTINPUTINFO
  $li.cbSize = [System.Runtime.InteropServices.Marshal]::SizeOf([type][LASTINPUTINFO])
  [void][FgWin]::GetLastInputInfo([ref]$li)
  $idle = [int](([FgWin]::GetTickCount() - $li.dwTime) / 1000)

  [Console]::Out.WriteLine(("{0}|{1}|{2}|{3}" -f $procId, $name, $idle, $title))
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds 2000
}
