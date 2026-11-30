/* 性能基准：把 YAML 引擎成本和插件自身成本分开测 */
import { stringify, parse } from "yaml";
import { DEFAULT_SETTINGS, parseCard, serializeCard } from "../src/data";
import { cardHTML, refreshWeak } from "../src/card";
import { mountHTML } from "../src/dom";
import { extractCardBlock, replaceCardBlock } from "../src/block";

const S = { ...DEFAULT_SETTINGS };

const BODY = [
  "type: weapon",
  "id: Weapon-002",
  "name: 连发短铳",
  "cat: 武器/投射物",
  "rare: 2",
  "owner: lin",
  "status: done",
  'created: "2026-11-21 10:12"',
  "attrs:",
  "  damage: 3",
  "  attack_interval: 0.4",
  "  projectile_speed: 9",
  "  max_range: 4",
  "optional:",
  "  spread: 12",
  "  projectile_count: 3",
  "lore: 三连发的贴脸火力",
  "vfx: 枪口三连闪，带短促后坐",
  "gameplay:",
  "  role: |",
  "    中距离压制",
  "    靠弹幕密度封走位",
  "  counter: 高护甲单位",
  "  synergy: 靠[[弹幕扩容]]撑密度；贴脸时换[[火焰喷射器]]补火",
  "  balance:",
  "    期望DPS: 6-8",
  "    强度: B",
  'note: ""',
].join("\n");

const node = parse(BODY) as Record<string, unknown>;

const FILE = [
  "---",
  "tags: [设计]",
  "---",
  "",
  "# 标题",
  "",
  ...Array.from({ length: 40 }, (_, i) => `普通正文第 ${i + 1} 行，用来把文件撑到接近真实大小。`),
  "",
  "```gdcard",
  BODY,
  "```",
  "",
  "结尾还有几行。",
].join("\n");

function bench(label: string, times: number, fn: () => void): number {
  for (let i = 0; i < Math.min(times, 200); i++) fn();
  const t0 = performance.now();
  for (let i = 0; i < times; i++) fn();
  const dt = (performance.now() - t0) / times;
  console.log(`  ${label.padEnd(30)} ${dt.toFixed(3)} ms`);
  return dt;
}

const data = parseCard(BODY, S);
const html = cardHTML(data, S, true);
const nodes = (html.match(/<[a-zA-Z][^>]*>/g) || []).length;

console.log("卡片体:", BODY.length, "字节 | 文件:", FILE.length, "字节 | HTML:", html.length, "字节 /", nodes, "标签");

console.log("\n[1] YAML 引擎本身（yaml@2，比 Obsidian 自带 js-yaml 慢）");
const tYamlParse = bench("yaml.parse", 3000, () => parse(BODY));
const tYamlStr = bench("yaml.stringify", 3000, () => stringify(node, { lineWidth: 0 }));

console.log("\n[2] 插件自身逻辑（parseYaml 已命中缓存，只有循环与字符串处理）");
const tParseOwn = bench("parseCard", 3000, () => parseCard(BODY, S));
const tSerOwn = bench("serializeCard", 3000, () => serializeCard(data, S));
const tHtml = bench("cardHTML 拼字符串", 3000, () => cardHTML(data, S, true));
bench("extractCardBlock (5KB)", 3000, () => extractCardBlock(FILE));
bench("replaceCardBlock (5KB)", 3000, () => replaceCardBlock(FILE, BODY, BODY));

console.log("\n[3] 卡片库 174 张的固定成本");
console.log(
  "  解析 " + ((tParseOwn + tYamlParse) * 174).toFixed(0) + " ms" +
  " | 序列化 " + ((tSerOwn + tYamlStr) * 174).toFixed(0) + " ms" +
  " | 拼 HTML " + (tHtml * 174).toFixed(0) + " ms" +
  " | 节点 " + nodes * 174
);

/* ---------------- DOM ---------------- */
(async () => {
  let jsdom: typeof import("jsdom");
  try {
    jsdom = await import("jsdom");
  } catch {
    console.log("\n[4] DOM 计时跳过（jsdom 未安装）");
    return;
  }
  const dom = new jsdom.JSDOM("<body></body>");
  const g = globalThis as unknown as Record<string, unknown>;
  g.window = dom.window;
  g.document = dom.window.document;
  g.DOMParser = (dom.window as unknown as Record<string, unknown>).DOMParser;
  g.Node = (dom.window as unknown as Record<string, unknown>).Node;

  // Obsidian 给 HTMLElement 扩了 empty()，jsdom 没有
  const proto = dom.window.Element.prototype as unknown as Record<string, unknown>;
  proto.empty = function (this: Element) {
    while (this.firstChild) this.removeChild(this.firstChild);
  };

  console.log("\n[4] DOM（jsdom 纯 JS 实现，绝对值偏大，看相对比例）");
  const box = dom.window.document.createElement("div");
  bench("mountHTML + refreshWeak", 300, () => {
    mountHTML(box, cardHTML(data, S, true));
    refreshWeak(box);
  });
  bench("只 mountHTML", 300, () => mountHTML(box, html));
  mountHTML(box, html);
  bench("只 refreshWeak（每次按键都跑）", 2000, () => refreshWeak(box));

  // 模拟「一张卡里连续打字」：每次 input 事件都 refreshWeak
  const tType = performance.now();
  for (let i = 0; i < 60; i++) refreshWeak(box);
  console.log(`  连续敲 60 个字符的 refreshWeak 累计 ${(performance.now() - tType).toFixed(0)} ms`);

  const grid = dom.window.document.createElement("div");
  const t0 = performance.now();
  for (let i = 0; i < 24; i++) {
    const cell = dom.window.document.createElement("div");
    const card = dom.window.document.createElement("div");
    cell.appendChild(card);
    mountHTML(card, cardHTML(data, S, false));
    refreshWeak(card);
    grid.appendChild(cell);
  }
  const t24 = performance.now() - t0;
  console.log(`  首屏 24 张（改后）    ${t24.toFixed(0)} ms, ${grid.querySelectorAll("*").length} 节点`);

  const t1 = performance.now();
  for (let i = 24; i < 174; i++) {
    const cell = dom.window.document.createElement("div");
    const card = dom.window.document.createElement("div");
    cell.appendChild(card);
    mountHTML(card, cardHTML(data, S, false));
    refreshWeak(card);
    grid.appendChild(cell);
  }
  console.log(`  全部 174 张（改前）   ${(t1 - t0 + (performance.now() - t1)).toFixed(0)} ms, ${grid.querySelectorAll("*").length} 节点`);
})();
