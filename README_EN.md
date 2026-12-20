<div align="center">

# 🌈 Rainbow Bridge

**Wire any Windows app into the "Open with" menu**

中文版 [README.md](README.md) · MIT License · v1.0.1

</div>

---

## What it does

Right-click a `.apk` file in Explorer → **Open with** → and your own application shows up
next to Notepad and the others. That's a *file association*.

Most desktop apps ship with one. Yours doesn't? Rainbow Bridge adds it:

- Any extension (`.apk` / `.pdf` / `.txt` / custom formats)
- Custom display name and icon
- **Electron apps: the app-directory argument is handled for you** (the most commonly missed detail)
- Core commands (install/uninstall/list/verify) have zero dependencies — Node.js is all you need; the optional `icon` command needs Python + Pillow

## Quick start

```bash
git clone https://gitee.com/invierno109/rainbow-bridge.git
cd rainbow-bridge

# A regular app
node rainbow-bridge.js install --exe "C:\path\to\app.exe" --ext apk --name "My App"

# An Electron app (one extra flag)
node rainbow-bridge.js install \
  --exe "C:\path\to\app\app.exe" \
  --ext apk \
  --name "My App" \
  --app-dir "C:\path\to\app\resources\app"
```

Now right-click a matching file → **Open with** → your app is listed.

> Explorer caches the association list. If it doesn't show up right away:
> `taskkill /f /im explorer.exe`

## Commands

| Command | Purpose |
|---|---|
| `install` | Register the association |
| `uninstall` | Remove it (and clean up leftover empty keys) |
| `list` | Show every "Open with" entry for an extension |
| `verify` | Validate the registration (including whether the exe exists) |
| `icon` | Generate a multi-size `.ico` from a hi-res PNG master or SVG (Pillow resampling, sharp small sizes) |

### Options

| Option | Required | Meaning |
|---|---|---|
| `--exe` | install | Path to the executable |
| `--ext` | yes | File extension, e.g. `apk` |
| `--name` | recommended | Display name in the menu |
| `--icon` | no | Path to an `.ico` file |
| `--app-dir` | Electron only | The application directory (see below) |
| `--progid` | no | Custom ProgID |

## Why Electron apps need `--app-dir`

Electron treats the **first positional argument as the app directory**. With only a file path:

```
app.exe "D:\xxx.apk"     ← the APK is executed as a JS entry point → SyntaxError
```

The correct form (assembled automatically for you):

```
app.exe "C:\...\resources\app" "%1"
```

This matches Electron's official `resources/app` layout: drop your app into
`resources/app` and Electron picks it up automatically.

## Icons: master image → ICO

Recommended: start from a high-res PNG master (≥512×512). Every size is generated
by high-quality resampling, so small icons keep the logo details:

```bash
node rainbow-bridge.js icon --png assets/icon.png --out assets/icon.ico
```

You can also start from SVG (Chrome headless renders a 512×512 master first, then resamples):

```bash
node rainbow-bridge.js icon --svg assets/icon.svg --out assets/icon.ico
```

- Resampling uses Python + Pillow (set `PYTHON` to pick the interpreter); the SVG path also needs Chrome (`CHROME_PATH`).
- **Why not render SVG at each small size**: thin strokes disappear at 16×16 and the logo turns into a blob. A hi-res master + downscaling avoids this.

## Implementation notes

These are all pitfalls learned the hard way; they're documented so you don't repeat them:

1. **Don't use `reg.exe`** — it's frequently blocklisted by corporate security policies.
   Rainbow Bridge goes through PowerShell and the .NET `RegistryKey` API, writing to
   **HKCU** (current user, no admin required).
2. **`OpenWithProgids` is what puts you in the "Open with" list** — setting only the
   `.ext` default value won't show anything in the menu.
3. **A REG_NONE value must be an empty byte array** (`[byte[]]@()`); a string throws
   a type mismatch.
4. **The default value's name is the empty string**, not `"(default)"`.
5. **.NET `CreateSubKey` rejects an `HKCU:\` prefix** — it would happily create a
   nested `HKEY_CURRENT_USER\HKCU\...` key. Strip the prefix.
6. **PowerShell writes to the system ANSI code page by default** — set
   `[Console]::OutputEncoding=[Text.Encoding]::UTF8` or Chinese names/paths come out garbled.
7. **Pass strings as Base64 (UTF-16LE)** to sidestep quoting and special characters.

## Use as a Skill (WorkBuddy / Claude Code, …)

The bundled `skill/SKILL.md` can be dropped straight into a skills directory:

```bash
# WorkBuddy user-level skills
cp -r skill ~/.workbuddy/skills/rainbow-bridge

# or project-level
cp -r skill <your-project>/.workbuddy/skills/rainbow-bridge
```

After that, just tell your agent "wire this app into the Open with menu".

## Safety

- Writes to `HKCU` only — no other users affected, no admin rights needed
- Doesn't touch system directories, install drivers, or modify the firewall
- `uninstall` removes everything it wrote (including the empty extension key when
  nothing else is left under it)

## License

[MIT](LICENSE) © 2026 Rainbow Bridge Contributors
