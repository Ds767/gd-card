/**
 * 卡片库回归测试：分页渲染、并发读、筛选/排序只重建网格。
 * jsdom 没有布局，这里手动把 clientHeight / scrollHeight 定义成可控值，
 * requestAnimationFrame 也换成手动队列（见 jsdom-env）。
 */
import { win, flushFrames } from "./jsdom-env";
import { TFile } from "obsidian";
import GDCardPlugin from "../src/main";
import { LibraryModal } from "../src/library";

const STATUSES = ["wip", "done", "idea", "dropped"];
const TOTAL = 60;
const PER_STATUS = TOTAL / STATUSES.length;

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, extra = ""): void {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? "PASS" : "FAIL"} | ${name}${extra ? " | " + extra : ""}`);
}
const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

function cardBody(i: number): string {
  return [
    "type: weapon",
    `id: Weapon-${i}`,
    `name: 卡${String(i).padStart(2, "0")}`,
    "cat: 武器/投射物",
    "rare: 1",
    "owner: user",
    `status: ${STATUSES[i % STATUSES.length]}`,
    `created: "2026-11-${String((i % 28) + 1).padStart(2, "0")} 10:00"`,
    "attrs:",
    `  damage: ${i}`,
    "  attack_interval: 2",
    "  projectile_speed: 5",
    "  max_range: 5",
    "optional: {}",
    `lore: 第 ${i} 张`,
    'vfx: ""',
    "gameplay:",
    '  role: ""',
    '  counter: ""',
    '  synergy: ""',
    "  balance:",
    "    期望DPS: 1",
    "    强度: D",
    'note: ""',
  ].join("\n");
}

async function main(): Promise<void> {
  const files: TFile[] = [];
  const bodies = new Map<string, string>();
  for (let i = 0; i < TOTAL; i++) {
    const f = new TFile();
    f.path = `卡片/卡${String(i).padStart(2, "0")}.md`;
    f.basename = `卡${i}`;
    f.extension = "md";
    f.stat = { mtime: i, ctime: 0, size: 0 };
    files.push(f);
    bodies.set(f.path, cardBody(i));
  }

  let inflight = 0;
  let maxConcurrent = 0;
  const app = {
    vault: {
      getFiles: () => files,
      getAbstractFileByPath: () => null,
      cachedRead: async (f: TFile) => {
        inflight++;
        maxConcurrent = Math.max(maxConcurrent, inflight);
        await sleep(1);
        inflight--;
        return "```gdcard\n" + (bodies.get(f.path) ?? "") + "\n```\n";
      },
    },
    workspace: {
      getLeaf: () => ({ openFile: async () => {} }),
      getActiveViewOfType: () => null,
      openLinkText: () => {},
    },
  };

  const plugin = new GDCardPlugin(app as never, {} as never);
  await plugin.onload();

  const modal = new LibraryModal(app as never, plugin as never);
  await modal.onOpen();

  const grid = modal.contentEl.querySelector(".gd-lib-grid") as HTMLElement;
  const cells = (): number => grid.querySelectorAll(".gd-lib-cell").length;
  const countEl = modal.contentEl.querySelector(".gd-lib-count") as HTMLElement;

  check("读到全部卡片", (modal as unknown as { cards: unknown[] }).cards.length === TOTAL);
  check("并发读文件", maxConcurrent > 1, `最大并发 ${maxConcurrent}`);
  check("首屏只渲染 24 张", cells() === 24, `cells=${cells()}`);

  /* 给容器一个确定的高度：每张卡 120px，视口 500px */
  Object.defineProperty(grid, "clientHeight", { configurable: true, value: 500 });
  Object.defineProperty(grid, "scrollHeight", { configurable: true, get: () => cells() * 120 });
  Object.defineProperty(grid, "scrollTop", { configurable: true, writable: true, value: 0 });

  flushFrames();
  check("首屏已填满时不继续渲染", cells() === 24, `cells=${cells()}`);

  grid.scrollTop = 2000;
  grid.dispatchEvent(new win.Event("scroll"));
  check("滚到底补到 48 张", cells() === 48, `cells=${cells()}`);

  flushFrames();
  grid.scrollTop = 5000;
  grid.dispatchEvent(new win.Event("scroll"));
  check("再滚一次补到 60 张", cells() === TOTAL, `cells=${cells()}`);

  grid.scrollTop = 9000;
  grid.dispatchEvent(new win.Event("scroll"));
  check("全部渲染后不再追加", cells() === TOTAL, `cells=${cells()}`);

  /* ---- 筛选：只重建网格 ---- */
  const select = modal.contentEl.querySelector("select.gd-lib-sort") as HTMLSelectElement;
  const chips = Array.from(modal.contentEl.querySelectorAll(".gd-filter")) as HTMLElement[];
  const doneChip = chips.find(c => c.textContent === "已实装");
  check("有筛选按钮", !!doneChip);

  doneChip?.dispatchEvent(new win.Event("click"));
  check("筛选后数量正确", cells() === PER_STATUS, `cells=${cells()}`);
  check("筛选后只剩该状态", grid.querySelectorAll(".gd-st-done").length === PER_STATUS &&
    grid.querySelectorAll(".gd-st-wip").length === 0);
  check("计数文案更新", countEl.textContent === `${PER_STATUS} 张`, countEl.textContent ?? "");
  check("筛选按钮高亮", doneChip?.classList.contains("is-on") === true);
  check("头部未重建（排序框是同一个节点）",
    modal.contentEl.querySelector("select.gd-lib-sort") === select);

  /* ---- 排序：也只重建网格 ---- */
  select.value = "name-asc";
  select.dispatchEvent(new win.Event("change"));
  await sleep(10);
  check("排序写回设置", plugin.settings.librarySort === "name-asc", plugin.settings.librarySort);
  check("排序后仍只渲染一页", cells() === PER_STATUS, `cells=${cells()}`);
  check("排序后头部仍在原节点", modal.contentEl.querySelector("select.gd-lib-sort") === select);

  /* ---- 空结果 ---- */
  const allChips = Array.from(modal.contentEl.querySelectorAll(".gd-filter")) as HTMLElement[];
  allChips[0]?.dispatchEvent(new win.Event("click")); // 回到全部
  check("回到全部显示 24 张", cells() === 24, `cells=${cells()}`);

  console.log(`\n---- ${pass} passed, ${fail} failed ----`);
  if (fail) process.exitCode = 1;
}

void main();
