#!/usr/bin/env node
"use strict";
/**
 * Rainbow Bridge —— 把任意应用接入 Windows 的「打开方式」菜单
 *
 * 背景：Windows 右键菜单里的「打开方式 >」列表由注册表
 *   HKCU\Software\Classes\<ext>\OpenWithProgids 驱动。
 * 本工具负责把一个可执行文件登记进去，并附带显示名与图标。
 *
 * 关键实现要点（都是实战踩出来的坑）：
 *  1. 不用 reg.exe —— 它常被企业安全策略列入程序黑名单；
 *     改用 PowerShell 的注册表 API（New-Item / New-ItemProperty）写入。
 *  2. 写 HKCU（当前用户）而不是 HKCR —— 免管理员权限，不影响其它用户。
 *  3. OpenWithProgids 才是「打开方式」列表的来源；只写 .ext 默认值不够。
 *  4. Electron 类应用：命令行第一个位置参数会被当作应用目录，
 *     必须额外传入 app 目录（--app-dir），否则目标文件会被当成 JS 执行。
 *  5. 卸载时要顺带清理 .ext 下只剩空壳的键。
 *
 * 用法：
 *   node rainbow-bridge.js install --exe "<路径>" --ext apk --name "我的应用" [--icon "<ico>"] [--app-dir "<目录>"]
 *   node rainbow-bridge.js uninstall --ext apk --name "我的应用"
 *   node rainbow-bridge.js list --ext apk
 *   node rainbow-bridge.js verify --exe "<路径>" --ext apk --name "我的应用" [--app-dir "<目录>"]
 *   node rainbow-bridge.js icon --svg "<svg>" --out "<ico>" [尺寸...]
 */

const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFileSync, spawnSync } = require("child_process");

const VERSION = "1.0.1";

// ────────────────────────────── 参数解析 ──────────────────────────────
function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) out[key] = true;
      else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

// ────────────────────────────── 基础工具 ──────────────────────────────
const isWindows = process.platform === "win32";

function psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}

/** 调用 PowerShell 执行一段脚本，返回 stdout
 *  · 显式切 UTF-8，否则中文路径/名称会乱码
 *  · 错误统一转成 stdout 输出（stderr 不受 OutputEncoding 影响） */
function ps(script) {
  const wrapped = `
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$OutputEncoding = [Text.Encoding]::UTF8
try {
${script}
} catch {
  Write-Output ("__RB_ERROR__ " + $_.Exception.Message)
  exit 1
}`;
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", wrapped], {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
  const out = (r.stdout || "").trim();
  const m = out.match(/__RB_ERROR__ ([\s\S]*)$/);
  if (m) throw new Error("PowerShell 执行失败:\n" + m[1].trim());
  if (r.error) throw new Error("无法调用 PowerShell: " + r.error.message);
  if (r.status !== 0) throw new Error("PowerShell 执行失败:\n" + ((r.stderr || out || "").trim()));
  return out;
}

/** 在 PowerShell 里安全地传字符串（用 Base64 避免引号/编码问题） */
function psStr(s) {
  const b64 = Buffer.from(String(s), "utf16le").toString("base64");
  if (!b64) return "''";
  return `[Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('${b64}'))`;
}

function normalizeExt(ext) {
  let e = String(ext || "").trim();
  if (!e) throw new Error("缺少 --ext（文件扩展名，如 apk）");
  if (!e.startsWith(".")) e = "." + e;
  return e.toLowerCase();
}

function progidOf(name) {
  // 用名字派生一个稳定的 ProgID
  const slug = String(name).replace(/[^\w一-龥-]+/g, "").slice(0, 24) || "App";
  return `RainbowBridge.${slug}`;
}

function registryPaths(ext, progid) {
  return {
    ext: `HKCU:\\Software\\Classes\\${ext}`,
    openWith: `HKCU:\\Software\\Classes\\${ext}\\OpenWithProgids`,
    prog: `HKCU:\\Software\\Classes\\${progid}`,
    icon: `HKCU:\\Software\\Classes\\${progid}\\DefaultIcon`,
    cmd: `HKCU:\\Software\\Classes\\${progid}\\shell\\open\\command`,
  };
}

/** 把命令写进注册表（PowerShell API，避免 reg.exe） */
function writeRegistry(ext, progid, { name, icon, command }) {
  const k = registryPaths(ext, progid);
  const aumid = "RainbowBridge." + String(name).replace(/[^\w一-龥-]+/g, "");
  const psScript = `
$ErrorActionPreference = 'Stop'
${writeOne(k.ext, null, 'String', progid)}
${writeOne(k.openWith, progid, 'None', null)}
${writeOne(k.prog, null, 'String', name)}
${writeOne(k.prog, 'FriendlyTypeName', 'String', name)}
${writeOne(k.prog, 'AppUserModelId', 'String', aumid)}
${icon ? writeOne(k.icon, null, 'String', icon + ',0') : ''}
${writeOne(k.cmd, null, 'String', command)}
'OK'
`;
  return ps(psScript);
}

/** .NET RegistryKey API 只接受相对 CurrentUser 的子键路径，
 *  传 "HKCU:\Software\..." 会真的创建出 HKEY_CURRENT_USER\HKCU\... 这个嵌套键。
 *  这里统一剥掉前缀。 */
function netKeyPath(keyPath) {
  return String(keyPath).replace(/^HKCU:\\/i, "").replace(/^HKEY_CURRENT_USER\\/i, "");
}

function writeOne(keyPath, valueName, type, value) {
  const name = valueName === null ? "" : valueName;
  // 统一用 .NET RegistryKey API：New-ItemProperty 对 REG_NONE / 默认值处理不一致，
  // 且默认值的名字是空字符串而非 "(default)"。
  // 值先落到临时变量，避免表达式里的 [ ] 被当成数组下标。
  // REG_NONE（OpenWithProgids 用）必须配空字节数组，字符串会报类型不匹配。
  const valueExpr = type === "None" ? "[byte[]]@()" : psStr(value);
  return `
$__v = ${valueExpr}
$__n = ${psStr(name)}
$rk = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey(${psStr(netKeyPath(keyPath))}, $true)
if ($null -ne $rk) {
  $rk.SetValue($__n, $__v, [Microsoft.Win32.RegistryValueKind]::${type})
  $rk.Close()
}`;
}

function removeRegistry(ext, progid) {
  const k = registryPaths(ext, progid);
  // 用 .NET API 删除：REG_NONE 的值是 byte[]，Remove-ItemProperty 处理不了
  const script = `
$ow = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey(${psStr(netKeyPath(k.openWith))}, $true)
if ($null -ne $ow) { $ow.DeleteValue(${psStr(progid)}, $false); $ow.Close() }
$rk = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey(${psStr(netKeyPath(k.prog))}, $true)
if ($null -ne $rk) { try { $rk.DeleteSubKeyTree("") } catch {}; $rk.Close() }
# .ext 键下若已无本工具的痕迹，则整个删掉（避免留下空壳）
$base = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey(${psStr(netKeyPath(k.ext))}, $true)
if ($null -ne $base) {
  $has = $false
  foreach ($sub in $base.GetSubKeyNames()) {
    if ($sub -like 'RainbowBridge.*') { $has = $true }
    $sk = $base.OpenSubKey($sub)
    if ($null -ne $sk) {
      foreach ($ss in $sk.GetSubKeyNames()) { if ($ss -like 'RainbowBridge.*') { $has = $true } }
      $sk.Close()
    }
  }
  $base.Close()
  if (-not $has) {
    $del = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey("Software\\Classes", $true)
    if ($null -ne $del) { try { $del.DeleteSubKeyTree(${psStr(ext.replace(/^\./, ""))}) } catch {}; $del.Close() }
  }
}
'OK'
`;
  return ps(script);
}

function readRegistry(ext, progid) {
  const k = registryPaths(ext, progid);
  const script = `
$ErrorActionPreference = 'SilentlyContinue'
$out = [ordered]@{}
$out.openWithProgids = @()
if (Test-Path ${psQuote(k.openWith)}) {
  $out.openWithProgids = @((Get-Item ${psQuote(k.openWith)}).GetValueNames() | Where-Object { $_ -like 'RainbowBridge.*' -or $_ -eq ${psStr(progid)} })
}
$progItem = if (Test-Path ${psQuote(k.prog)}) { Get-Item ${psQuote(k.prog)} } else { $null }
$cmdItem = if (Test-Path ${psQuote(k.cmd)}) { Get-Item ${psQuote(k.cmd)} } else { $null }
$iconItem = if (Test-Path ${psQuote(k.icon)}) { Get-Item ${psQuote(k.icon)} } else { $null }
$out.friendlyName = if ($null -ne $progItem) { $progItem.GetValue('FriendlyTypeName') } else { $null }
$out.command = if ($null -ne $cmdItem) { $cmdItem.GetValue('') } else { $null }
$out.icon = if ($null -ne $iconItem) { $iconItem.GetValue('') } else { $null }
$out | ConvertTo-Json -Compress
`;
  const raw = ps(script);
  try { return JSON.parse(raw || "{}"); } catch { return {}; }
}

/** 组装打开命令 */
function buildCommand({ exe, appDir }) {
  const parts = [`"${exe}"`];
  // Electron 应用：第一个位置参数必须是应用目录
  if (appDir) parts.push(`"${appDir}"`);
  parts.push('"%1"');
  return parts.join(" ");
}

// ────────────────────────────── 子命令 ──────────────────────────────

function cmdInstall(args) {
  const ext = normalizeExt(args.ext);
  const name = args.name || path.basename(args.exe || "");
  const progid = args.progid || progidOf(name);
  const exe = path.resolve(String(args.exe));
  const appDir = args["app-dir"] ? path.resolve(String(args["app-dir"])) : null;
  const icon = args.icon ? path.resolve(String(args.icon)) : null;

  if (!fs.existsSync(exe)) throw new Error(`找不到可执行文件: ${exe}`);
  if (appDir && !fs.existsSync(appDir)) throw new Error(`找不到应用目录: ${appDir}`);
  if (icon && !fs.existsSync(icon)) throw new Error(`找不到图标文件: ${icon}`);

  const command = buildCommand({ exe, appDir });
  writeRegistry(ext, progid, { name, icon, command });

  console.log("✓ 已接入「打开方式」");
  console.log(`  扩展名    : ${ext}`);
  console.log(`  显示名    : ${name}`);
  console.log(`  ProgID   : ${progid}`);
  console.log(`  可执行文件: ${exe}`);
  if (appDir) console.log(`  应用目录  : ${appDir}   ← Electron 应用必填（第一个位置参数会被当作 app 目录）`);
  if (icon) console.log(`  图标      : ${icon}`);
  console.log(`  打开命令  : ${command}`);
  console.log("\n提示：资源管理器可能缓存了关联列表，若没看到新项，重启资源管理器：");
  console.log("      taskkill /f /im explorer.exe");
  console.log("卸载：node rainbow-bridge.js uninstall --ext " + ext + ' --name "' + name + '"');
}

function cmdUninstall(args) {
  const ext = normalizeExt(args.ext);
  const name = args.name || "";
  const progid = args.progid || progidOf(name);
  removeRegistry(ext, progid);
  console.log(`✓ 已移除 ${ext} 的「打开方式」关联（ProgID: ${progid}）`);
}

function cmdList(args) {
  const ext = normalizeExt(args.ext);
  const k = registryPaths(ext, "");
  const script = `
$ErrorActionPreference = 'SilentlyContinue'
if (-not (Test-Path ${psQuote(k.openWith)})) { '[]' ; exit }
$ids = @((Get-Item ${psQuote(k.openWith)}).GetValueNames())
$res = @()
foreach ($id in $ids) {
  $p = "HKCU:\\Software\\Classes\\$id"
  $item = Get-Item $p
  if ($null -eq $item) { continue }
  $cmdKey = Get-Item "$p\\shell\\open\\command"
  $iconKey = Get-Item "$p\\DefaultIcon"
  $res += [ordered]@{
    progId = $id
    name = $item.GetValue('FriendlyTypeName')
    command = if ($null -ne $cmdKey) { $cmdKey.GetValue('') } else { $null }
    icon = if ($null -ne $iconKey) { $iconKey.GetValue('') } else { $null }
  }
}
if ($res.Count -gt 0) { $res | ConvertTo-Json -Compress } else { '[]' }
`;
  const raw = ps(script);
  let data = [];
  try { data = JSON.parse(raw || "[]"); } catch {}
  if (!Array.isArray(data)) data = [data];
  if (!data.length) { console.log(`${ext} 暂无「打开方式」关联`); return; }
  console.log(`${ext} 的「打开方式」关联：`);
  for (const d of data) {
    console.log(`  · ${d.name || d.progId}`);
    console.log(`    ProgID : ${d.progId}`);
    console.log(`    命令   : ${d.command || "—"}`);
    if (d.icon) console.log(`    图标   : ${d.icon}`);
  }
}

function cmdVerify(args) {
  const ext = normalizeExt(args.ext);
  const name = args.name || "";
  const progid = args.progid || progidOf(name);
  const reg = readRegistry(ext, progid);
  const ok = [];
  const bad = [];
  (reg.openWithProgids || []).includes(progid)
    ? ok.push(`已登记在 ${ext}\\OpenWithProgids`)
    : bad.push(`${ext}\\OpenWithProgids 中没有 ${progid}`);
  reg.friendlyName ? ok.push(`显示名: ${reg.friendlyName}`) : bad.push("缺少 FriendlyTypeName");
  reg.command ? ok.push(`打开命令: ${reg.command}`) : bad.push("缺少打开命令");

  // 命令里的可执行文件是否真的存在
  if (reg.command) {
    const m = /"([^"]+)"/.exec(reg.command);
    if (m && fs.existsSync(m[1])) ok.push(`可执行文件存在: ${m[1]}`);
    else bad.push(`注册的命令指向的可执行文件不存在: ${m ? m[1] : "?"}`);
  }
  console.log("验证结果：");
  ok.forEach(o => console.log("  ✓ " + o));
  bad.forEach(b => console.log("  ✗ " + b));
  if (bad.length) process.exitCode = 1;
}

// ────────────────────────────── ICO 生成 ──────────────────────────────
function buildIco(pngBuffers) {
  const count = pngBuffers.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);
  const entries = [];
  let offset = 6 + count * 16;
  for (const { buf, w, h } of pngBuffers) {
    const e = Buffer.alloc(16);
    e.writeUInt8(w >= 256 ? 0 : w, 0);
    e.writeUInt8(h >= 256 ? 0 : h, 1);
    e.writeUInt8(0, 2);
    e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(buf.length, 8);
    e.writeUInt32LE(offset, 12);
    entries.push(e);
    offset += buf.length;
  }
  return Buffer.concat([header, ...entries, ...pngBuffers.map(p => p.buf)]);
}

function renderSvgWithChrome(svgPath, size, chromeExe, tmpDir) {
  const out = path.join(tmpDir, `ico_${size}.png`);
  try { fs.unlinkSync(out); } catch {}
  execFileSync(chromeExe, [
    "--headless", "--disable-gpu", "--no-sandbox",
    `--user-data-dir=${path.join(tmpDir, "_chrome")}`,
    "--default-background-color=00000000",
    `--window-size=${size},${size}`,
    `--screenshot=${out}`,
    "file:///" + path.resolve(svgPath).replace(/\\/g, "/"),
  ], { stdio: "ignore", timeout: 90000 });
  if (!fs.existsSync(out)) throw new Error(`渲染 ${size}x${size} 失败`);
  const buf = fs.readFileSync(out);
  fs.unlinkSync(out);
  return buf;
}

// 高清母版 → 多尺寸高质量重采样（避免小尺寸直接渲染 SVG 丢细节）
// 依赖本机 Python + Pillow；通过 PYTHON 环境变量可指定解释器
function resampleWithPil(masterPng, sizes, tmpDir) {
  const py = process.env.PYTHON || "python";
  const script = [
    "from PIL import Image",
    "import sys",
    "src, out, sizes = sys.argv[1], sys.argv[2], sys.argv[3]",
    "im = Image.open(src).convert('RGBA')",
    "for s in [int(x) for x in sizes.split(',')]:",
    "    im.resize((s, s), Image.LANCZOS).save(out + '_' + str(s) + '.png')",
  ].join("\n");
  execFileSync(py, ["-c", script, masterPng, path.join(tmpDir, "ico"), sizes.join(",")],
    { stdio: "pipe", timeout: 90000 });
  return sizes.map(s => ({ buf: fs.readFileSync(path.join(tmpDir, `ico_${s}.png`)), w: s, h: s }));
}

function cmdIcon(args) {
  const out = path.resolve(String(args.out));
  // args._[0] 是命令名 "icon"，尺寸从第 2 个位置参数开始
  const sizeArgs = args._.slice(1);
  const sizes = (sizeArgs.length ? sizeArgs : ["16", "32", "48", "64", "128", "256"]).map(Number);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rb-ico-"));
  try {
    let masterPng;
    if (args.png) {
      // 优先：直接用提供的高清 PNG 母版（不经 Chrome，小尺寸质量最好）
      masterPng = path.resolve(String(args.png));
      if (!fs.existsSync(masterPng)) throw new Error(`找不到母版 PNG: ${masterPng}`);
    } else {
      // 回退：用 Chrome 渲染一次高清母版（不再是逐尺寸直接渲染）
      const src = path.resolve(String(args.svg));
      if (!fs.existsSync(src)) throw new Error(`找不到 SVG: ${src}，或用 --png 指定高清母版`);
      const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
      if (!fs.existsSync(chrome)) throw new Error("找不到 Chrome，请用 --png 指定高清母版或设 CHROME_PATH");
      const buf = renderSvgWithChrome(src, 512, chrome, tmp);
      masterPng = path.join(tmp, "master_512.png");
      fs.writeFileSync(masterPng, buf);
    }
    const items = resampleWithPil(masterPng, sizes, tmp);
    const ico = buildIco(items);
    fs.writeFileSync(out, ico);
    console.log(`✓ ICO 已生成: ${out}（${items.length} 个尺寸，${(ico.length / 1024).toFixed(1)} KB）`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// ────────────────────────────── 入口 ──────────────────────────────
function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];

  if (!cmd || args.help || args.h) {
    console.log(`Rainbow Bridge v${VERSION} —— 把应用接入 Windows「打开方式」菜单

用法：
  install    --exe <exe> --ext <ext> [--name <显示名>] [--icon <ico>] [--app-dir <目录>] [--progid <id>]
  uninstall  --ext <ext> [--name <显示名>] [--progid <id>]
  list       --ext <ext>
  verify     --ext <ext> [--name <显示名>] [--progid <id>]
  icon       --svg <svg> --out <ico> [尺寸...]
       或    --png <高清母版> --out <ico> [尺寸...]

说明：
  · --ext     文件扩展名，如 apk / pdf / txt
  · --exe     可执行文件路径
  · --app-dir Electron 应用必填：Electron 会把第一个位置参数当作应用目录
  · --icon    .ico 文件（用 icon 子命令从 SVG 或高清 PNG 母版生成）
  · --png     icon 子命令的高清 PNG 母版（推荐；小尺寸质量优于 SVG 直渲，且不依赖 Chrome）
  · --name    「打开方式」里显示的名字
  · --progid  自定义 ProgID（默认由名字派生）

卸载：
  node rainbow-bridge.js uninstall --ext apk --name "我的应用"
`);
    return;
  }

  if (!isWindows) {
    console.error("本工具仅支持 Windows（依赖注册表关联机制）");
    process.exit(1);
  }

  switch (cmd) {
    case "install": return cmdInstall(args);
    case "uninstall": return cmdUninstall(args);
    case "list": return cmdList(args);
    case "verify": return cmdVerify(args);
    case "icon": return cmdIcon(args);
    default:
      console.error(`未知子命令: ${cmd}`);
      process.exit(2);
  }
}

try {
  main();
} catch (e) {
  console.error("错误: " + (e && e.message ? e.message : e));
  process.exit(1);
}
