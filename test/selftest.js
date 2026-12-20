"use strict";
// Rainbow Bridge 自测：在真实注册表上跑一遍 安装 → 验证 → 列表 → 卸载
// 用一个专用扩展名（.rbselftest），避免影响真实关联
// 运行: node test/selftest.js
const path = require("path");
const { execFileSync } = require("child_process");
const fs = require("fs");

const CLI = path.join(__dirname, "..", "rainbow-bridge.js");
const EXT = ".rbselftest";
const NAME = "Rainbow Bridge 自测";
let pass = 0, fail = 0;
function check(n, c, x) {
  if (c) { pass++; console.log("PASS " + n); }
  else { fail++; console.log("FAIL " + n + (x ? " [" + x + "]" : "")); }
}
function run(args) {
  try {
    return execFileSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  } catch (e) {
    return (e.stdout || "") + (e.stderr || "");
  }
}

if (process.platform !== "win32") {
  console.log("跳过：仅支持 Windows");
  process.exit(0);
}

// 用一个确实存在的可执行文件做被测对象（当前 node 可执行文件）
const EXE = process.execPath;

console.log("Rainbow Bridge 自测");
console.log("被测可执行文件:", EXE);
console.log("");

// 1) 安装
const installOut = run(["install", "--exe", EXE, "--ext", EXT, "--name", NAME, "--progid", "RainbowBridge.SelfTest"]);
check("install 成功", /已接入/.test(installOut), installOut.slice(0, 200));

// 2) 验证
const verifyOut = run(["verify", "--ext", EXT, "--name", NAME, "--progid", "RainbowBridge.SelfTest"]);
check("verify 全部通过（无 ✗）", !verifyOut.includes("✗"), verifyOut);

// 3) 列表里能看到
const listOut = run(["list", "--ext", EXT]);
check("list 能查到刚注册的项", listOut.includes(NAME), listOut);

// 4) 幂等：重复安装不应报错
const reinstall = run(["install", "--exe", EXE, "--ext", EXT, "--name", NAME, "--progid", "RainbowBridge.SelfTest"]);
check("重复安装幂等", /已接入/.test(reinstall), reinstall.slice(0, 120));

// 5) 卸载
const uninstallOut = run(["uninstall", "--ext", EXT, "--name", NAME, "--progid", "RainbowBridge.SelfTest"]);
check("uninstall 成功", /已移除/.test(uninstallOut), uninstallOut.slice(0, 200));

// 6) 卸载后应查不到
const listAfter = run(["list", "--ext", EXT]);
check("卸载后列表为空", /暂无/.test(listAfter), listAfter);

console.log(`\n==== ${pass}/${pass + fail} PASS, ${fail} FAIL ====`);
process.exit(fail ? 1 : 0);
