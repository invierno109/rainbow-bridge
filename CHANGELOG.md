# 更新日志

本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [1.0.1] - 2026-12-17

### 修复
- **`icon` 命令小尺寸图标失真**：旧实现对每个尺寸直接用 Chrome 渲染 SVG，16×16/32×32
  下细线条丢失，logo 退化为灰色块。改为「先出高清母版，再高质量重采样」：
  - 新增 `--png <高清母版>` 参数（推荐，不经 Chrome）
  - SVG 路径改为先渲染 512×512 母版再重采样，不再逐尺寸渲染
  - 重采样用 Python + Pillow（`PYTHON` 可指定解释器）
- 同步更新 README（中英）与 Skill 文档的版本说明与推荐用法。

## [1.0.0] - 2026-12-08

首个版本。把「把应用接入 Windows 打开方式菜单」这套方案抽成通用工具。

### 新增
- **通用 CLI**（`rainbow-bridge.js`，零依赖，仅需 Node.js ≥ 16）
  - `install` —— 注册文件关联，支持任意扩展名、自定义显示名、图标
  - `uninstall` —— 移除关联，并顺带清理 `.ext` 下遗留的空壳键
  - `list` —— 列出某扩展名当前的所有「打开方式」项
  - `verify` —— 校验注册是否正确（含可执行文件是否真实存在）
  - `icon` —— 从 SVG 生成多尺寸 `.ico`（Chrome headless 渲染 + 手写 ICO 封装，无需图像库）
- **Electron 应用支持**：`--app-dir` 参数解决「Electron 把第一个位置参数当作应用目录、
  导致目标文件被当 JS 执行」的问题
- **Skill 包装**（`skill/SKILL.md`）：可直接放进 WorkBuddy / Claude Code 等的技能目录
- **自测脚本**（`test/selftest.js`）：在真实注册表上跑 安装 → 验证 → 列表 → 幂等 → 卸载 → 清空
- 中英双语 README，MIT 许可证

### 实现要点
- 走 PowerShell + .NET `RegistryKey` API，**不调用 `reg.exe`**（常被企业安全策略列入黑名单）
- 只写 **HKCU**（当前用户），免管理员权限，不影响其它用户
- 字符串参数以 Base64（UTF-16LE）传递，规避引号与特殊字符
- 显式设置 PowerShell 输出为 UTF-8，避免中文名与路径乱码
