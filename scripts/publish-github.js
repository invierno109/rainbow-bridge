"use strict";
// 创建 GitHub 仓库并推送
// 用法: GITHUB_TOKEN=<PAT> node scripts/publish-github.js [仓库名] [--desc "描述"] [--private]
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

const token = (process.env.GITHUB_TOKEN || "").trim();
if (!token) {
  console.error("缺少 GITHUB_TOKEN。请生成 Personal Access Token（勾选 repo 权限）后设置环境变量：");
  console.error("  PowerShell: $env:GITHUB_TOKEN = \"ghp_xxx\"");
  console.error("  Bash      : export GITHUB_TOKEN=ghp_xxx");
  process.exit(2);
}

function api(method, apiPath, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = https.request({
      hostname: "api.github.com",
      path: apiPath,
      method,
      headers: {
        "Authorization": `Bearer ${token}`,
        "Accept": "application/vnd.github+json",
        "User-Agent": "Rainbow-Bridge-Publisher",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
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
  // 1) 确认身份
  const user = await api("GET", "/user");
  console.log(`已认证为 GitHub 用户: ${user.login}`);

  // 2) 仓库是否已存在
  let repo = null;
  try {
    repo = await api("GET", `/repos/${user.login}/${name}`);
    console.log(`仓库已存在: ${repo.full_name}`);
  } catch {
    console.log(`仓库不存在，创建中: ${user.login}/${name}`);
    repo = await api("POST", "/user/repos", {
      name,
      description,
      private: isPrivate,
      auto_init: false,
      has_issues: true,
      has_wiki: false,
      license_template: "mit",
    });
    console.log(`✓ 已创建: ${repo.html_url}`);
  }

  // 3) 补描述（创建时若没传上）
  if (description && !repo.description) {
    try {
      await api("PATCH", `/repos/${user.login}/${name}`, { description });
      console.log("✓ 已补全仓库描述");
    } catch (e) { console.warn("设置描述失败:", e.message); }
  }

  // 4) remote + push
  const remoteUrl = `https://github.com/${user.login}/${name}.git`;
  try { execFileSync("git", ["remote", "remove", "github"], { cwd: REPO_DIR, stdio: "ignore" }); } catch {}
  execFileSync("git", ["remote", "add", "github", remoteUrl], { cwd: REPO_DIR });

  // 用 askpass 传 token，避免落盘到 .git/config
  const askpass = path.join(ROOT, ".github-askpass.tmp.js");
  fs.writeFileSync(askpass, `#!/bin/sh\ncase "$1" in\n  *sername*) echo "${user.login}";;\n  *) echo "${token}";;\nesac\n`, { mode: 0o755 });
  const env = Object.assign({}, process.env, { GIT_ASKPASS: askpass, GIT_TERMINAL_PROMPT: "0" });
  try {
    execFileSync("git", ["push", "-u", "github", "HEAD:refs/heads/main"], { cwd: REPO_DIR, stdio: "inherit", env });
    console.log(`\n✓ 推送完成: ${repo.html_url}`);
    // 同步 master -> main（若远端默认分支是 master）
    try {
      execFileSync("git", ["push", "github", "HEAD:refs/heads/master"], { cwd: REPO_DIR, stdio: "ignore", env });
      console.log("✓ 同时推送了 master 分支");
    } catch {}
  } finally {
    try { fs.unlinkSync(askpass); } catch {}
  }

  // 5) 打 tag
  try {
    execFileSync("git", ["tag", "-f", "v1.0.0"], { cwd: REPO_DIR, stdio: "ignore" });
    execFileSync("git", ["push", "github", "v1.0.0"], { cwd: REPO_DIR, stdio: "ignore", env });
    console.log("✓ 已打标签 v1.0.0");
  } catch (e) { console.warn("打标签失败:", e.message); }
})().catch(e => { console.error("失败:", e.message); process.exit(1); });
