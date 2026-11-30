/**
 * 输入 / 保存路径的真 DOM 回归测试（jsdom）。
 * 重点验证两件事：改动不会因为「延迟读取」而丢失；页面隐藏时能强制落盘。
 */
import { win } from "./jsdom-env";
import GDCardPlugin from "../src/main";


const BODY = [
  "type: weapon",
  "id: Weapon-009",
  "name: 测试枪",
  "cat: 武器/投射物",
  "rare: 1",
  "owner: user",
  "status: wip",
  'created: "2026-11-29 20:00"',
  "attrs:",
  "  damage: 5",
  "  attack_interval: 2",
  "  projectile_speed: 5",
  "  max_range: 5",
  "optional:",
  "  spread: 12",
  "lore: 测试",
  'vfx: ""',
  "gameplay:",
  '  role: ""',
  '  counter: ""',
  "  synergy: 和 [[火焰喷射器]] 联动",
  "  balance:",
  "    期望DPS: 2",
  "    强度: D",
  'note: ""',
].join("\n");

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, extra = ""): void {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? "PASS" : "FAIL"} | ${name}${extra ? " | " + extra : ""}`);
}
const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

async function main(): Promise<void> {
  const app = {
    vault: {
      getAbstractFileByPath: () => null,
      getFiles: () => [],
      cachedRead: async () => "",
      process: async () => {},
    },
    workspace: {
      getLeaf: () => ({ openFile: async () => {} }),
      getActiveViewOfType: () => null,
      openLinkText: () => {},
    },
  };

  const plugin = new GDCardPlugin(app as never, {} as never);
  await plugin.onload();

  const writes: string[] = [];
  plugin.writeCard = async (path: string, _old: string, body: string) => {
    writes.push(body);
    return { path } as never;
  };

  const proc = (globalThis as unknown as Record<string, unknown>).__gdProcessor as (
    s: string, el: HTMLElement, ctx: unknown
  ) => void;
  const el = win.document.createElement("div");
  win.document.body.appendChild(el);
  proc(BODY, el, { sourcePath: "卡片/测试枪.md", addChild: (c: { onload(): void }) => c.onload() });

  const type = (node: Element | null, text: string): void => {
    if (!node) throw new Error("节点不存在");
    node.textContent = text;
    node.dispatchEvent(new win.Event("input", { bubbles: true }));
  };
  const last = (): string => writes[writes.length - 1] ?? "";
  const field = (sel: string): HTMLElement | null => el.querySelector<HTMLElement>(sel);
  /** focusout / blur 的监听挂在 .gdcard 上，事件要从它身上派发 */
  const card = (): Element | null => el.querySelector(".gdcard");

  /* ---- 1. 失焦才写盘 ---- */
  type(field('.gd-v[data-attr="damage"]'), "99");
  check("输入后不立即写盘", writes.length === 0);
  card()?.dispatchEvent(new win.Event("focusout"));
  await sleep(320);
  check("失焦后写盘 1 次", writes.length === 1, `writes=${writes.length}`);
  check("写入含新值", /damage:\s*99/.test(last()));

  /* ---- 2. 连续改两个字段都不丢 ---- */
  type(field('.gd-v[data-attr="max_range"]'), "8");
  type(field('[data-bal="强度"]'), "A");
  card()?.dispatchEvent(new win.Event("focusout"));
  await sleep(320);
  check("多字段同时保存", /max_range:\s*8/.test(last()) && /强度:\s*A/.test(last()));

  /* ---- 3. 点删除时，未失焦的输入也要带上 ---- */
  type(field('.gd-v[data-attr="damage"]'), "123");
  field("[data-del]")?.dispatchEvent(new win.Event("click", { bubbles: true }));
  await sleep(60);
  check("删除属性时保留未失焦输入", /damage:\s*123/.test(last()) && !/spread/.test(last()), last().split("\n")[0]);

  /* ---- 4. 焦点仍在卡内时，普通保存被守卫挡住，但页面隐藏要强制写 ---- */
  type(field('.gd-v[data-attr="damage"]'), "321");
  const focused = field('.gd-v[data-attr="damage"]');
  Object.defineProperty(win.document, "activeElement", { configurable: true, get: () => focused });
  const before = writes.length;
  await sleep(1000); // 让 900ms 防抖触发一次
  check("焦点在卡内时不写盘", writes.length === before, `writes=${writes.length}`);

  Object.defineProperty(win.document, "visibilityState", { configurable: true, get: () => "hidden" });
  win.document.dispatchEvent(new win.Event("visibilitychange"));
  await sleep(80);
  check("页面隐藏时强制写盘", writes.length > before && /damage:\s*321/.test(last()));
  delete (win.document as unknown as Record<string, unknown>).activeElement;
  delete (win.document as unknown as Record<string, unknown>).visibilityState;

  /* ---- 5. 联动富文本改写后不能把 [[ ]] 读丢 ---- */
  field(".gd-rich")?.dispatchEvent(new win.Event("click", { bubbles: true }));
  const rich = field(".gd-rich");
  check("点击后进入富文本编辑", rich?.getAttribute("contenteditable") === "true");
  if (rich) {
    rich.textContent = "改过的联动 [[火焰喷射器]] 还在";
    rich.dispatchEvent(new win.Event("blur"));
  }
  await sleep(400);
  check("富文本保存保留双链", /\[\[火焰喷射器\]\]/.test(last()) && /改过的联动/.test(last()), last().split("\n").find(l => l.includes("synergy")) ?? "");

  console.log(`\n---- ${pass} passed, ${fail} failed ----`);
  if (fail) process.exitCode = 1;
}

void main();
