import { App, Modal, TFile, normalizePath } from "obsidian";
import type GDCardPlugin from "./main";
import { CardData, STATUS_LABEL, STATUS_ORDER, Status, parseCard } from "./data";
import { cardHTML, refreshWeak } from "./card";
import { mountHTML } from "./dom";
import { extractCardBlock } from "./block";

const SORT_OPTIONS: Array<[string, string]> = [
  ["mtime-desc", "最近修改"],
  ["created-desc", "创建时间 新→旧"],
  ["created-asc", "创建时间 旧→新"],
  ["rare-desc", "稀有度 高→低"],
  ["name-asc", "名称"],
  ["status", "开发状态"],
];

/** 首屏渲染张数，滚动到底再补一批。卡片多时手机端全靠它不卡 */
const PAGE = 24;
/** 一次并发读多少个文件：太多会占满手机的 I/O 队列，太少又退化成串行 */
const READ_BATCH = 16;
/** 距离底部多少像素开始补下一批 */
const LOAD_AHEAD = 400;

type Item = { file: TFile; data: CardData };

/** 卡片库：扫描卡片目录，按开发状态筛选 + 多种排序，点卡片跳到对应笔记 */
export class LibraryModal extends Modal {
  private cards: Item[] = [];
  private filter: Status | "all" = "all";

  private headEl!: HTMLElement;
  private gridEl!: HTMLElement;
  private countEl!: HTMLElement;
  private chips = new Map<Status | "all", HTMLElement>();

  /** 当前筛选后的列表，以及已经挂到 DOM 的张数 */
  private list: Item[] = [];
  private shown = 0;

  constructor(app: App, private plugin: GDCardPlugin) {
    super(app);
    this.modalEl.addClass("gd-lib-modal");
  }

  async onOpen(): Promise<void> {
    this.titleEl.setText("卡片库");
    const loading = this.contentEl.createDiv({ cls: "gd-lib-loading", text: "正在读取卡片…" });
    await this.load(loading);
    loading.remove();

    this.headEl = this.contentEl.createDiv({ cls: "gd-lib-head" });
    this.gridEl = this.contentEl.createDiv({ cls: "gd-lib-grid" });
    // 只挂一个滚动监听：滚到底才继续渲染，已显示的卡片不重建
    this.gridEl.addEventListener("scroll", this.handleScroll, { passive: true });

    this.buildHead();
    this.applyFilter();
  }

  /* ---------------- 读取 ---------------- */

  private async load(loading: HTMLElement): Promise<void> {
    const folder = normalizePath(this.plugin.settings.cardFolder || "卡片");
    const files: TFile[] = [];
    // 范围限制在卡片目录：先按路径前缀过滤，目录外的文件不读取
    for (const f of this.app.vault.getFiles()) {
      if (f.extension !== "md") continue;
      if (!(f.path === folder || f.path.startsWith(folder + "/"))) continue;
      files.push(f);
    }

    this.cards = [];
    for (let i = 0; i < files.length; i += READ_BATCH) {
      const batch = files.slice(i, i + READ_BATCH);
      // 并发读：串行的 for-await 在手机上等于几百次独立的 I/O 等待
      const texts = await Promise.all(batch.map(f => this.app.vault.cachedRead(f)));
      for (let k = 0; k < batch.length; k++) {
        const body = extractCardBlock(texts[k]);
        if (!body) continue;
        this.cards.push({ file: batch[k], data: parseCard(body, this.plugin.settings) });
      }
      if (files.length > READ_BATCH) {
        loading.setText(
          `正在读取卡片… ${Math.min(i + READ_BATCH, files.length)}/${files.length}`
        );
      }
    }
  }

  private sorted(): Item[] {
    const arr = [...this.cards];
    const byCreated = (a: Item, b: Item) =>
      (a.data.created || "").localeCompare(b.data.created || "");
    const mtime = (x: Item) => x.file.stat?.mtime ?? 0;

    switch (this.plugin.settings.librarySort) {
      case "created-asc":
        arr.sort(byCreated);
        break;
      case "created-desc":
        arr.sort((a, b) => byCreated(b, a));
        break;
      case "rare-desc":
        arr.sort((a, b) => (Number(b.data.rare) || 0) - (Number(a.data.rare) || 0) || byCreated(a, b));
        break;
      case "name-asc":
        arr.sort((a, b) => (a.data.name || "").localeCompare(b.data.name || "", "zh"));
        break;
      case "status":
        arr.sort((a, b) =>
          STATUS_ORDER.indexOf(a.data.status) - STATUS_ORDER.indexOf(b.data.status) || byCreated(a, b));
        break;
      default:
        arr.sort((a, b) => mtime(b) - mtime(a));
    }
    return arr;
  }

  /* ---------------- 头部（只建一次） ---------------- */

  private buildHead(): void {
    const top = this.headEl.createDiv({ cls: "gd-lib-top" });

    const titleBox = top.createDiv({ cls: "gd-lib-title" });
    titleBox.createEl("h2", { text: "卡片库" });
    this.countEl = titleBox.createSpan({ cls: "gd-lib-count" });

    const tools = top.createDiv({ cls: "gd-lib-tools" });
    const sel = tools.createEl("select", { cls: "dropdown gd-lib-sort" });
    for (const [value, label] of SORT_OPTIONS) {
      const opt = sel.createEl("option", { text: label });
      opt.value = value;
      if (this.plugin.settings.librarySort === value) opt.selected = true;
    }
    sel.onchange = () => {
      this.plugin.settings.librarySort = sel.value;
      void this.plugin.saveSettings();
      this.applyFilter(); // 只重建网格，下拉框本身不动
    };

    const chips = this.headEl.createDiv({ cls: "gd-lib-chips" });
    const filters: Array<[Status | "all", string]> = [
      ["all", "全部"],
      ...STATUS_ORDER.map(s => [s, STATUS_LABEL[s]] as [Status, string]),
    ];
    for (const [key, label] of filters) {
      const b = chips.createEl("button", { cls: "gd-filter", text: label });
      b.onclick = () => { this.filter = key; this.applyFilter(); };
      this.chips.set(key, b);
    }
  }

  /* ---------------- 网格（筛选/排序只重建这里） ---------------- */

  private applyFilter(): void {
    const all = this.sorted();
    this.list = this.filter === "all" ? all : all.filter(c => c.data.status === this.filter);

    this.countEl.setText(`${this.list.length} 张`);
    for (const [k, el] of this.chips) el.toggleClass("is-on", k === this.filter);

    this.gridEl.empty();
    this.shown = 0;

    if (!this.list.length) {
      this.gridEl.createDiv({
        cls: "gd-lib-empty",
        text: this.cards.length
          ? "这个状态下还没有卡片。"
          : "还没有卡片，用左侧功能区的 ＋ 新建一张。",
      });
      return;
    }
    this.more();
  }

  /** 追加一批卡片；不够填满时自动继续补 */
  private more(): void {
    const end = Math.min(this.shown + PAGE, this.list.length);
    const frag = document.createDocumentFragment();
    for (; this.shown < end; this.shown++) frag.appendChild(this.cell(this.list[this.shown]));
    this.gridEl.appendChild(frag);

    if (this.shown < this.list.length) {
      // 内容没超过容器高度时不会有滚动事件，这里主动补下一批
      window.requestAnimationFrame(() => this.fillViewport());
    }
  }

  private fillViewport(): void {
    if (!this.gridEl.isConnected) return;
    if (this.shown >= this.list.length) return;
    if (this.gridEl.scrollHeight <= this.gridEl.clientHeight + 200) this.more();
  }

  private onScroll(): void {
    if (this.shown >= this.list.length) return;
    const el = this.gridEl;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - LOAD_AHEAD) this.more();
  }

  private handleScroll = (): void => this.onScroll();

  private cell(item: Item): HTMLElement {
    const cell = createDiv({ cls: "gd-lib-cell" });
    const card = cell.createDiv({ cls: "gdcard gd-static" });
    mountHTML(card, cardHTML(item.data, this.plugin.settings, false));
    refreshWeak(card);
    cell.onclick = () => {
      void this.app.workspace.getLeaf(false).openFile(item.file);
      this.close();
    };
    return cell;
  }

  onClose(): void {
    this.gridEl?.removeEventListener("scroll", this.handleScroll);
    this.contentEl.empty();
    this.cards = [];
    this.list = [];
    this.chips.clear();
  }
}
