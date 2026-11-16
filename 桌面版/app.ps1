<#
  刷题鸭 · 本地版启动 / 安装脚本
  ------------------------------------------------------------
  用法（一般不用手敲，双击同目录的 .bat 就行）：
    刷题鸭.ps1              直接用独立窗口打开
    刷题鸭.ps1 -Install     在桌面建一个带鸭子图标的快捷方式
    刷题鸭.ps1 -Uninstall   删掉桌面 / 开始菜单的快捷方式
    刷题鸭.ps1 -Install -Pin 顺带钉到任务栏（不一定被系统策略允许）

  为什么要绕这一圈：
    Chrome 的 --app= 参数要求「合法的 URL」。实测（见 .workbuddy/tmp/appmode-probe.js）：
      --app=C:\...\刷题鸭.html        → 只开了个新标签页，程序没起来
      --app=file:///C:/.../刷题鸭.html → 同样退回新标签页（路径里有中文就不行）
      --app=file:///C:/.../%E5%88%B7...html → ✅ 正常
    所以必须先把路径转成百分号编码的 file URL（System.Uri 的 AbsoluteUri 正好干这个）。
#>
param(
  [switch]$Install,
  [switch]$Uninstall,
  [switch]$Pin
)

$ErrorActionPreference = 'Stop'

$here = $PSScriptRoot
if (-not $here) { $here = Split-Path -Parent $MyInvocation.MyCommand.Path }
$html = Join-Path $here '刷题鸭.html'
$ico  = Join-Path $here '刷题鸭.ico'
$appName = '刷题鸭'

function Write-Step($msg) { Write-Host $msg }

function Find-Browser {
  $pf   = $env:ProgramFiles
  $pf86 = ${env:ProgramFiles(x86)}
  $lad  = $env:LOCALAPPDATA
  $cands = New-Object System.Collections.ArrayList
  foreach ($base in @($pf, $pf86, $lad)) {
    if (-not $base) { continue }
    [void]$cands.Add((Join-Path $base 'Google\Chrome\Application\chrome.exe'))
    [void]$cands.Add((Join-Path $base 'Microsoft\Edge\Application\msedge.exe'))
    [void]$cands.Add((Join-Path $base 'BraveSoftware\Brave-Browser\Application\brave.exe'))
  }
  foreach ($p in $cands) {
    if ($p -and (Test-Path -LiteralPath $p)) { return $p }
  }
  return $null
}

function Get-AppUrl {
  # AbsoluteUri 会把空格、中文全部转成 %XX —— 这正是 --app= 唯一认的写法
  return ([System.Uri]::new($html)).AbsoluteUri
}

function Get-ShortcutPaths {
  # 只做「当前用户」的桌面 + 开始菜单：公共桌面（C:\Users\Public）普通账号写不进去，
  # 硬试只会多一行报错；而且会给多用户机器造出多余副本。
  $list = New-Object System.Collections.ArrayList
  [void]$list.Add((Join-Path ([Environment]::GetFolderPath('Desktop')) ($appName + '.lnk')))
  [void]$list.Add((Join-Path ([Environment]::GetFolderPath('StartMenu')) ('Programs\' + $appName + '.lnk')))
  return $list
}

# ---------------- 卸载 ----------------
if ($Uninstall) {
  $n = 0
  foreach ($p in (Get-ShortcutPaths)) {
    if (Test-Path -LiteralPath $p) {
      Remove-Item -LiteralPath $p -Force
      Write-Step ("  已删除 " + $p)
      $n++
    }
  }
  if ($n -eq 0) { Write-Step '  没找到快捷方式，可能已经删过了。' }
  Write-Step ''
  Write-Step '提示：题库数据还在浏览器里，卸载快捷方式不会丢题。'
  Write-Step '      真要清空，进软件「设置 → 数据管理」自己删。'
  exit 0
}

# ---------------- 检查 ----------------
if (-not (Test-Path -LiteralPath $html)) {
  Write-Host ''
  Write-Host '  [X] 找不到 刷题鸭.html' -ForegroundColor Red
  Write-Host ('      应该在：' + $html)
  Write-Host '      请把整个「桌面版」文件夹一起复制，不要只拿走 .bat / .lnk。'
  exit 1
}

$browser = Find-Browser
if (-not $browser) {
  Write-Host ''
  Write-Host '  [X] 没找到 Chrome / Edge 浏览器' -ForegroundColor Red
  Write-Host '      这个软件要靠浏览器的「独立应用窗口」模式运行，'
  Write-Host '      装一个 Chrome 或 Edge（Win10/11 一般自带 Edge）后再试。'
  Write-Host ''
  Write-Host '      临时办法：直接双击 刷题鸭.html，用默认浏览器打开也能刷题，'
  Write-Host '               只是会带地址栏，不像个软件。'
  exit 1
}

$url = Get-AppUrl

# ---------------- 安装（建快捷方式） ----------------
if ($Install) {
  $made = 0
  foreach ($p in (Get-ShortcutPaths)) {
    # 目标目录不一定存在（开始菜单基本都在），不存在就跳过而不是报错
    $dir = Split-Path -Parent $p
    if (-not (Test-Path -LiteralPath $dir)) { continue }
    try {
      $ws = New-Object -ComObject WScript.Shell
      $lnk = $ws.CreateShortcut($p)
      $lnk.TargetPath = $browser
      $lnk.Arguments = '--app="' + $url + '" --window-size=1320,900'
      if (Test-Path -LiteralPath $ico) { $lnk.IconLocation = $ico + ',0' }
      $lnk.WorkingDirectory = $here
      $lnk.Description = '刷题鸭 · 本地刷题软件（题库与进度都存在本机）'
      $lnk.Save()
      Write-Step ('  [OK] ' + $p)
      $made++
    } catch {
      Write-Step ('  [跳过] ' + $p + ' —— ' + $_.Exception.Message)
    }
  }

  # 任务栏固定：把 lnk 拷进 User Pinned，多数系统需要用户自己点「固定」
  if ($Pin) {
    $pinned = Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar'
    if (Test-Path -LiteralPath $pinned) {
      $src = Join-Path ([Environment]::GetFolderPath('Desktop')) ($appName + '.lnk')
      if (Test-Path -LiteralPath $src) {
        Copy-Item -LiteralPath $src -Destination (Join-Path $pinned ($appName + '.lnk')) -Force
        Write-Step '  [OK] 已尝试固定到任务栏（若没出现，右键任务栏图标选「固定」）'
      }
    }
  }

  Write-Step ''
  if ($made -gt 0) {
    Write-Step '装好了。桌面上现在有一个「刷题鸭」，双击就能刷。'
    Write-Step ''
    Write-Step '数据放在哪：浏览器本地存档（和以前双击 index.html 完全同一份），'
    Write-Step '            所以原来那些题打开就在，不用搬家。'
  } else {
    Write-Step '没能创建快捷方式。可以直接双击同目录的「直接打开.bat」使用。'
    exit 1
  }
  exit 0
}

# ---------------- 直接启动 ----------------
Write-Step ('  启动器：' + $browser)
Write-Step ('  页面：  ' + $url)
Start-Process -FilePath $browser -ArgumentList ('--app="' + $url + '" --window-size=1320,900')
Write-Step '  已打开独立窗口，可以关掉这个黑框了。'
exit 0
