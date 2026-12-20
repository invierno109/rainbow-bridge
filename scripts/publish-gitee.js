"use strict";
// 创建/更新 Gitee 仓库并推送
// 用法: GITEE_TOKEN=<私人令牌> node scripts/publish-gitee.js [仓库名] [--desc "描述"] [--private]
const https = require("https");
const path = require("path");
const fs = require("fs");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const REPO_DIR = ROOT;
const args = process.argv.slice(2);
const name = args.find(a => !a.startsWith("--")) || path.basename(ROOT);
const descIdx = args.indexOf("--desc");
const description = descIdx >= 0 ? args[descIdx + 1] : "";
const isPrivate = args.includes("--private");

const token = (process.env.GITEE_TOKEN || "").trim();
if (!token) {
  console.error("缺少 GITEE_TOKEN。在 Gitee → 设置 → 私人令牌 生成（勾选 projects 权限）：");
  console.error("  PowerShell: $env:GITEE_TOKEN = \"xxx\"");
  console.error("  Bash      : export GITEE_TOKEN=xxx");
  process.exit(2);
}

function api(method, apiPath, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const url = new URL("https://gitee.com/api/v5" + apiPath);
    url.searchParams.set("access_token", token);
    const req = https.request(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Rainbow-Bridge-Publisher",
        ...(payload ? { "Content-Length": Buffer.byteLength(payload) } : {}),
      },
    }, res => {
      let d = "";
      res.on("data", c => d += c);
      res.on("end", () => {
        let j = null;
        try { j = JSON.parse(d); } catch {}
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(j || {});
        else reject(new Error(`HTTP ${res.statusCode}: ${(j && j.message) || d.slice(0, 300)}`));
      });
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

(async () => {
  const user = await api("GET", "/user");
  console.log(`已认证为 Gitee 用户: ${user.login}`);

  let repo = null;
  try {
    repo = await api("GET", `/repos/${user.login}/${name}`);
    console.log(`仓库已存在: ${repo.full_name}`);
    if (description && repo.description !== description) {
      await api("PATCH", `/repos/${user.login}/${name}`, { description, name });
      console.log("✓ 已更新仓库描述");
    }
  } catch {
    console.log(`仓库不存在，创建中: ${user.login}/${name}`);
    repo = await api("POST", "/user/repos", {
      name, path: name, description,
      private: isPrivate, auto_init: false,
      has_issues: true, has_wiki: false, license_template: "mit",
    });
    console.log(`✓ 已创建: ${repo.html_url}`);
  }

  const remoteUrl = `https://gitee.com/${user.login}/${name}.git`;
  try { execFileSync("git", ["remote", "remove", "gitee"], { cwd: REPO_DIR, stdio: "ignore" }); } catch {}
  execFileSync("git", ["remote", "add", "gitee", remoteUrl], { cwd: REPO_DIR });

  const askpass = path.join(ROOT, ".gitee-askpass.tmp.js");
  fs.writeFileSync(askpass, `#!/bin/sh\ncase "$1" in\n  *sername*) echo "${user.login}";;\n  *) echo "${token}";;\nesac\n`, { mode: 0o755 });
  const env = Object.assign({}, process.env, { GIT_ASKPASS: askpass, GIT_TERMINAL_PROMPT: "0" });
  try {
    execFileSync("git", ["push", "-u", "gitee", "HEAD:refs/heads/master"], { cwd: REPO_DIR, stdio: "inherit", env });
    console.log(`\n✓ 推送完成: ${repo.html_url}`);
  } finally {
    try { fs.unlinkSync(askpass); } catch {}
  }

  try {
    execFileSync("git", ["tag", "-f", "v1.0.0"], { cwd: REPO_DIR, stdio: "ignore" });
    execFileSync("git", ["push", "gitee", "v1.0.0"], { cwd: REPO_DIR, stdio: "ignore", env });
    console.log("✓ 已打标签 v1.0.0");
  } catch (e) { console.warn("打标签失败:", e.message); }
})().catch(e => { console.error("失败:", e.message); process.exit(1); });
