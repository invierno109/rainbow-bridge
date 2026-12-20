<div align="center">

# 🌈 Rainbow Bridge

**把任意应用接入 Windows 的「打开方式」菜单**

[English](README_EN.md) · MIT License · v1.0.1

</div>

---

## 它解决什么问题

在 Windows 资源管理器里右键一个 `.apk` 文件 → **打开方式** → 列表里除了记事本、其它应用，
还有你自己的程序 —— 这就是「文件关联」。

大多数桌面应用都自带这个能力，但你自己的应用没有？Rainbow Bridge 帮你补上：

- 任意扩展名（`.apk` / `.pdf` / `.txt` / 自定义格式）
- 自定义显示名与图标
- **Electron 应用自动处理 app 目录参数**（最容易踩坑的地方）
- 核心命令（install/uninstall/list/verify）零依赖，只需 Node.js；`icon` 命令可选，需 Python + Pillow

## 快速开始

```bash
git clone https://gitee.com/invierno109/rainbow-bridge.git
cd rainbow-bridge

# 普通应用
node rainbow-bridge.js install --exe "C:\path\to\app.exe" --ext apk --name "我的应用"

# Electron 应用（多一个 --app-dir）
node rainbow-bridge.js install \
  --exe "C:\path\to\app\app.exe" \
  --ext apk \
  --name "我的应用" \
  --app-dir "C:\path\to\app\resources\app"
```

完成后，右键对应类型的文件 →「打开方式」就能看到你的应用。

> 资源管理器会缓存关联列表，若没立刻看到，重启资源管理器：
> `taskkill /f /im explorer.exe`

## 命令一览

| 命令 | 作用 |
|---|---|
| `install` | 注册关联 |
| `uninstall` | 移除关联（顺带清理空壳键） |
| `list` | 查看某扩展名当前的所有「打开方式」项 |
| `verify` | 校验注册是否正确（含可执行文件是否存在） |
| `icon` | 从高清 PNG 母版或 SVG 生成多尺寸 `.ico`（Pillow 重采样，小尺寸不失真） |

### 参数

| 参数 | 必填 | 说明 |
|---|---|---|
| `--exe` | install | 可执行文件路径 |
| `--ext` | 是 | 文件扩展名，如 `apk` |
| `--name` | 建议 | 「打开方式」里显示的名字 |
| `--icon` | 否 | `.ico` 路径 |
| `--app-dir` | Electron 必填 | 应用目录（见下） |
| `--progid` | 否 | 自定义 ProgID |

## 为什么 Electron 应用必须带 `--app-dir`

Electron 把命令行的**第一个位置参数当作应用目录**。若只传文件路径：

```
app.exe "D:\xxx.apk"     ← APK 被当成 JS 入口去执行，报 SyntaxError
```

正确形式（工具会自动拼装）：

```
app.exe "C:\...\resources\app" "%1"
```

这也是 Electron 官方推荐的 `resources/app` 布局：
把应用放到 `resources/app` 目录后，Electron 会自动加载它。

## 图标：高清母版 → ICO

推荐用高清 PNG 母版（≥512×512），各尺寸经高质量重采样生成，小尺寸也能保留 logo 细节：

```bash
node rainbow-bridge.js icon --png assets/icon.png --out assets/icon.ico
```

也可从 SVG 生成（先用 Chrome headless 渲染 512×512 母版，再重采样）：

```bash
node rainbow-bridge.js icon --svg assets/icon.svg --out assets/icon.ico
```

- 重采样用 Python + Pillow（可用 `PYTHON` 环境变量指定解释器）；SVG 路径还需 Chrome（`CHROME_PATH`）。
- **为什么不在小尺寸直接渲染 SVG**：细线条在 16×16 下会丢失，logo 变成色块。先出高清母版再缩放可避免此问题。

## 实现要点

这几个都是实战踩出来的坑，README 的目的是让你别再踩一遍：

1. **不要用 `reg.exe`** —— 它常被企业安全策略列入程序黑名单。Rainbow Bridge 走
   PowerShell + .NET `RegistryKey` API，写 **HKCU**（当前用户，免管理员）。
2. **`OpenWithProgids` 才是「打开方式」列表的来源** —— 只写 `.ext` 的默认值，菜单里不会出现。
3. **REG_NONE 的值必须是空字节数组** `[byte[]]@()`，传字符串报类型不匹配。
4. **默认值名是空字符串**，不是 `"(default)"`。
5. **.NET `CreateSubKey` 不接受 `HKCU:\` 前缀** —— 会真的建出 `HKEY_CURRENT_USER\HKCU\...`
   这种嵌套键，必须剥掉前缀。
6. **PowerShell 输出默认走系统 ANSI 代码页** —— 必须显式设 UTF-8，否则中文名与路径乱码。
7. **字符串参数用 Base64（UTF-16LE）传递** —— 避开引号与特殊字符。

## 作为 Skill 使用（WorkBuddy / Claude Code 等）

仓库内的 `skill/SKILL.md` 可直接放进技能目录：

```bash
# WorkBuddy 用户级技能目录
cp -r skill ~/.workbuddy/skills/rainbow-bridge

# 或项目级
cp -r skill <your-project>/.workbuddy/skills/rainbow-bridge
```

之后直接对 Agent 说「把这个应用接入打开方式菜单」即可。

## 安全性

- 只写 `HKCU`，不影响其它用户，不需要管理员权限
- 不修改系统目录，不安装驱动，不改防火墙
- `uninstall` 会完整清理自己写入的键（若 `.ext` 下已无本工具痕迹，连空壳一并删除）

## 许可证

[MIT](LICENSE) © 2026 Rainbow Bridge Contributors
