#!/usr/bin/env node
/**
 * 发布前校验：推上去的 tag 必须与 manifest.json 的 version 一致。
 * 版本号对不上时，release 资产和源码就是两套东西，attestation 也会指向错误的提交。
 */
import fs from "node:fs";

const manifest = JSON.parse(fs.readFileSync("manifest.json", "utf8"));
const tag = (process.env.GITHUB_REF_NAME || process.argv[2] || "").replace(/^v/, "");

if (!tag) {
  console.log("未提供 tag，跳过版本校验");
  process.exit(0);
}

if (tag !== manifest.version) {
  console.error(`✗ tag「${tag}」与 manifest.json 版本「${manifest.version}」不一致`);
  console.error(`  发版前请先 npm run bump，让三处版本号对上再打 tag`);
  process.exit(1);
}

console.log(`✓ 版本校验通过：${tag}`);
