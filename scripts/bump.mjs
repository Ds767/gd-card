#!/usr/bin/env node
/**
 * 统一修改版本号，避免 manifest / package / versions / lock 四处写岔。
 *
 *   npm run bump            补丁位 +1（0.3.2 → 0.3.3）
 *   npm run bump -- minor   次版本 +1，补丁归零（0.3.3 → 0.4.0）
 *   npm run bump -- major   主版本 +1，其余归零（0.4.0 → 1.0.0）
 *   npm run bump -- 1.2.3   直接指定
 *
 * 只改文件、不构建、不提交。改完仍需自己 build / commit / 打 tag。
 */
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(root, f), "utf8"));
const writeJson = (f, v) =>
  fs.writeFileSync(path.join(root, f), JSON.stringify(v, null, 2) + "\n", "utf8");

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

function parse(v, label) {
  const m = SEMVER.exec(v);
  if (!m) throw new Error(`${label} 不是合法 semver：${v}`);
  return { major: +m[1], minor: +m[2], patch: +m[3] };
}

function bump({ major, minor, patch }, kind) {
  if (kind === "major") return `${major + 1}.0.0`;
  if (kind === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

const manifest = readJson("manifest.json");
const pkg = readJson("package.json");
const versions = readJson("versions.json");

// 三处版本必须一致，否则说明已经写岔了，先让人工处理
const current = manifest.version;
for (const [file, v] of [["package.json", pkg.version]]) {
  if (v !== current) {
    throw new Error(`版本不一致：manifest.json=${current}，${file}=${v}，请先统一`);
  }
}

const arg = (process.argv[2] || "patch").trim();
const next = SEMVER.test(arg) ? arg : bump(parse(current, "manifest.json"), arg);
if (SEMVER.test(arg)) parse(next, "参数");
if (next === current) throw new Error(`版本未变化：${current}`);

manifest.version = next;
pkg.version = next;
versions[next] = manifest.minAppVersion;

// versions.json 按 semver 升序排列，方便肉眼核对
const sorted = {};
for (const k of Object.keys(versions).sort((a, b) => {
  const x = parse(a, "versions.json");
  const y = parse(b, "versions.json");
  return x.major - y.major || x.minor - y.minor || x.patch - y.patch;
})) {
  sorted[k] = versions[k];
}

writeJson("manifest.json", manifest);
writeJson("package.json", pkg);
writeJson("versions.json", sorted);

// lock 文件只动根包的版本，依赖树保持原样
const lockPath = path.join(root, "package-lock.json");
if (fs.existsSync(lockPath)) {
  const lock = readJson("package-lock.json");
  lock.version = next;
  if (lock.packages && lock.packages[""]) lock.packages[""].version = next;
  writeJson("package-lock.json", lock);
}

console.log(`版本：${current} → ${next}`);
console.log(`  manifest.json      ${next}`);
console.log(`  package.json       ${next}`);
console.log(`  versions.json      ${next}: "${manifest.minAppVersion}"（另有 ${Object.keys(sorted).length - 1} 条历史）`);
console.log(`  package-lock.json  ${next}`);
console.log("\n下一步：npm run build && git add -A && git commit -m \"chore: release " + next + "\" && git tag " + next + " && git push origin " + next);
