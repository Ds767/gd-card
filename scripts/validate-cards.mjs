/**
 * 卡片库校验脚本：解析卡片目录下全部 gdcard 块，
 * 检查必有字段、ID 唯一性、[[双链]] 引用闭合（武器文件 + 联动道具.md）。
 * 卡片内容已独立于插件仓库，默认校验 ../卡片设计/。
 * 用法：node scripts/validate-cards.mjs [卡片目录] [道具文档路径]
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cardDir = process.argv[2] ? resolve(process.argv[2]) : join(root, "..", "卡片设计", "卡片");
const itemDoc = process.argv[3] ? resolve(process.argv[3]) : join(root, "..", "卡片设计", "联动道具.md");

const REQUIRED_ATTRS = ["damage", "attack_interval", "projectile_speed", "max_range"];
const STATUSES = ["wip", "done", "idea", "dropped"];
const errors = [];
const warns = [];
const names = new Set();
const ids = new Map();
const linkRefs = []; // {from, target}
const stat = { rare: {}, tier: {}, cat: {} };

const files = readdirSync(cardDir).filter(f => f.endsWith(".md"));
for (const f of files) {
  const src = readFileSync(join(cardDir, f), "utf8");
  const m = src.match(/```gdcard\s*\n([\s\S]*?)```/);
  if (!m) { errors.push(`${f}: 缺少 gdcard 代码块`); continue; }
  let d;
  try { d = parse(m[1]); } catch (e) { errors.push(`${f}: YAML 解析失败 ${e.message}`); continue; }

  for (const k of ["type", "id", "name", "cat", "rare", "owner", "status", "created"]) {
    if (d[k] === undefined || d[k] === "") errors.push(`${f}: 缺字段 ${k}`);
  }
  if (d.status && !STATUSES.includes(d.status)) errors.push(`${f}: 非法 status ${d.status}`);
  if (d.name !== f.replace(/\.md$/, "")) errors.push(`${f}: 文件名与 name(${d.name}) 不一致`);
  if (names.has(d.name)) errors.push(`${f}: name 重复 ${d.name}`);
  names.add(d.name);
  if (ids.has(d.id)) errors.push(`${f}: id 重复 ${d.id}`);
  ids.set(d.id, f);

  for (const a of REQUIRED_ATTRS) {
    if (d.attrs?.[a] === undefined || d.attrs?.[a] === "") errors.push(`${f}: 缺必有属性 ${a}`);
  }
  if (typeof d.attrs?.damage !== "number" || d.attrs.damage <= 0) errors.push(`${f}: damage 非法`);
  if (typeof d.attrs?.attack_interval !== "number" || d.attrs.attack_interval <= 0) errors.push(`${f}: attack_interval 非法`);

  const gp = d.gameplay ?? {};
  for (const k of ["role", "counter", "synergy"]) {
    if (gp[k] === undefined) warns.push(`${f}: gameplay.${k} 键缺失`);
  }
  for (const k of ["期望DPS", "强度"]) {
    if (!gp.balance?.[k]) errors.push(`${f}: 缺平衡指标 ${k}`);
  }

  stat.rare[d.rare] = (stat.rare[d.rare] ?? 0) + 1;
  const tier = String(gp.balance?.["强度"] ?? "?");
  stat.tier[tier] = (stat.tier[tier] ?? 0) + 1;
  stat.cat[d.cat] = (stat.cat[d.cat] ?? 0) + 1;

  for (const lm of m[1].matchAll(/\[\[([^\]]+)\]\]/g)) {
    linkRefs.push({ from: d.name, target: lm[1] });
  }
}

// 道具文档中的道具名（表格首列）
const itemSrc = readFileSync(itemDoc, "utf8");
const itemNames = new Set();
for (const line of itemSrc.split("\n")) {
  const mm = line.match(/^\|\s*([^|]+?)\s*\|\s*(\d)\s*\|/);
  if (mm && !mm[1].includes("道具") && !mm[1].includes("---")) itemNames.add(mm[1]);
}
// 文档表格里的 [[武器]] 引用也纳入校验
for (const lm of itemSrc.matchAll(/\[\[([^\]]+)\]\]/g)) {
  linkRefs.push({ from: "联动道具.md", target: lm[1] });
}

let broken = 0;
for (const r of linkRefs) {
  if (!names.has(r.target) && !itemNames.has(r.target)) {
    errors.push(`未闭合引用: ${r.from} -> [[${r.target}]]`);
    broken++;
  }
}

console.log(`卡片文件: ${files.length} | ID: ${ids.size} | 道具: ${itemNames.size} | 双链: ${linkRefs.length} 条（未闭合 ${broken}）`);
console.log("稀有度分布:", JSON.stringify(stat.rare));
console.log("强度分布:", JSON.stringify(stat.tier));
console.log("分类分布:", JSON.stringify(stat.cat));
const expectIds = Array.from({ length: 35 }, (_, i) => `Weapon-${String(i + 1).padStart(3, "0")}`);
const missing = expectIds.filter(i => !ids.has(i));
if (missing.length) warns.push(`ID 缺口: ${missing.join(", ")}`);
if (warns.length) { console.log("\n警告:"); warns.forEach(w => console.log("  " + w)); }
if (errors.length) { console.log("\n错误:"); errors.forEach(e => console.log("  " + e)); process.exit(1); }
console.log("\n全部校验通过。");
