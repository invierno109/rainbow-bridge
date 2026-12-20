---
name: rainbow-bridge
description: 把任意 Windows 应用接入系统「打开方式」菜单（文件关联），支持任意扩展名、自定义显示名与图标，Electron 应用自动处理 app 目录参数。当用户想让自己的应用出现在右键「打开方式」列表、或想让某类文件默认由自己的程序处理时使用。
---

# Rainbow Bridge

把应用接入 Windows 文件关联，让它出现在右键菜单的 **「打开方式 >」** 二级列表里。

## 何时使用

- 「我想让我的应用出现在 .apk / .pdf / .xyz 的『打开方式』菜单里」
- 「右键文件时看不到我的程序」
- 「怎么让双击某类文件用我的程序打开」
- 需要给 Electron / Node 应用做文件关联

## 快速开始

```bash
# 普通应用
node rainbow-bridge.js install \
  --exe "C:\path\to\app.exe" \
  --ext apk \
  --name "我的应用"

# Electron 应用（必须带 --app-dir）
node rainbow-bridge.js install \
  --exe "C:\path\to\app\app.exe" \
  --ext apk \
  --name "我的应用" \
  --app-dir "C:\path\to\app\resources\app"

# 卸载
node rainbow-bridge.js uninstall --ext apk --name "我的应用"
```

## 关键参数

| 参数 | 必填 | 说明 |
|---|---|---|
| `--exe` | install 必填 | 可执行文件路径 |
| `--ext` | 必填 | 文件扩展名，如 `apk`（可省略前导点） |
| `--name` | 建议填 | 「打开方式」里显示的名字 |
| `--icon` | 可选 | `.ico` 文件路径 |
| `--app-dir` | Electron 必填 | 应用目录，见下方说明 |
| `--progid` | 可选 | 自定义 ProgID，默认由名字派生 |

## Electron 应用必须带 --app-dir

**Electron 会把命令行的第一个位置参数当作应用目录**。若只传文件路径：

```
app.exe "D:\xxx.apk"        ← APK 被当成 JS 入口执行 → SyntaxError
```

正确形式（工具会自动拼装）：

```
app.exe "C:\...\resources\app" "%1"
```

## 图标生成（高清母版 → ICO）

推荐用高清 PNG 母版（≥512×512），各尺寸高质量重采样，小尺寸不丢 logo 细节：

```bash
node rainbow-bridge.js icon --png assets/icon.png --out assets/icon.ico
```

也可从 SVG 生成（Chrome 先渲染 512×512 母版，再重采样）：

```bash
node rainbow-bridge.js icon --svg assets/icon.svg --out assets/icon.ico
```

重采样用 Python + Pillow（`PYTHON` 可指定解释器）；SVG 路径另需 Chrome（`CHROME_PATH`）。
**不要逐尺寸直接渲染 SVG**：16×16 下细线条会丢失，logo 变灰色块。
默认生成 16/32/48/64/128/256 六档。

## 其他子命令

```bash
node rainbow-bridge.js list --ext apk      # 查看某扩展名当前的所有关联
node rainbow-bridge.js verify --ext apk --name "我的应用"   # 校验注册是否正确
```

## 实现要点（踩过的坑，改动时注意）

1. **不用 `reg.exe`** —— 常被企业安全策略列入程序黑名单。工具通过 PowerShell 调用
   .NET `RegistryKey` API 写入 HKCU，免管理员权限。
2. **写 HKCU 而非 HKCR** —— 只影响当前用户，不需要管理员。
3. **`OpenWithProgids` 才是「打开方式」列表的来源** —— 只写 `.ext` 默认值不会出现在菜单里。
4. **REG_NONE 的值必须是空字节数组** `[byte[]]@()`，传字符串会报类型不匹配。
5. **默认值名是空字符串**，不是 `"(default)"`。
6. **.NET `CreateSubKey` 不接受 `HKCU:\` 前缀** —— 会真的创建 `HKEY_CURRENT_USER\HKCU\...`
   嵌套键，必须剥掉前缀。
7. **PowerShell 输出默认走系统 ANSI 代码页** —— 必须显式设
   `[Console]::OutputEncoding=[Text.Encoding]::UTF8`，否则中文名/路径乱码。
8. **字符串参数用 Base64 传递**（UTF-16LE）—— 避免引号与特殊字符问题。

## 卸载后仍不显示？

资源管理器会缓存关联列表，重启资源管理器即可：

```powershell
taskkill /f /im explorer.exe
```
