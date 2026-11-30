import { parse, stringify } from "yaml";

/** 测试用桩：Obsidian 的 parseYaml / stringifyYaml 也是 YAML，行为足够接近 */

export function parseYaml(src: string) {
  return parse(src);
}

export function stringifyYaml(v: unknown) {
  // lineWidth: 0 —— 关掉自动折行，写出来的格式更接近 Obsidian
  return stringify(v, { lineWidth: 0 });
}

export function normalizePath(p: string): string {
  return String(p || "")
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^\/|\/$/g, "");
}

/* 以下只有占位意义，测试里不会真正实例化 */
export class Modal {
  modalEl: HTMLElement;
  titleEl: HTMLElement;
  contentEl: HTMLElement;

  constructor(public app: unknown) {
    const doc = (globalThis as unknown as Record<string, Document>).document;
    this.modalEl = doc.createElement("div");
    this.titleEl = doc.createElement("div");
    this.contentEl = doc.createElement("div");
    this.modalEl.append(this.titleEl, this.contentEl);
    doc.body.appendChild(this.modalEl);
  }

  open(): void { void this.onOpen(); }
  close(): void { this.onClose(); this.modalEl.remove(); }
  onOpen(): void {}
  onClose(): void {}
}
export class Notice {
  message: string;
  constructor(message: string, public duration?: number) {
    this.message = message;
  }
  setMessage(m: string): this {
    this.message = m;
    return this;
  }
  hide(): void {}
}
export class TFile {
  path = "";
  basename = "";
  extension = "md";
  parent: unknown = null;
  stat = { mtime: 0 };
}

/* ---- DOM 测试需要的骨架：把事件真正挂上去、能手动触发 onload ---- */

export class Component {
  private disposers: Array<() => void> = [];

  register(fn: () => void): void {
    this.disposers.push(fn);
  }

  registerDomEvent(
    el: EventTarget,
    type: string,
    cb: EventListenerOrEventListenerObject,
    opts?: AddEventListenerOptions
  ): void {
    el.addEventListener(type, cb, opts);
    this.disposers.push(() => el.removeEventListener(type, cb, opts));
  }

  registerEvent(): void {}
  onload(): void {}
  onunload(): void {}

  unload(): void {
    for (const d of this.disposers) d();
    this.disposers = [];
  }
}

export class MarkdownRenderChild extends Component {
  constructor(public containerEl: HTMLElement) {
    super();
  }
}

export class Plugin extends Component {
  constructor(public app: unknown, public manifest: unknown = {}) {
    super();
  }
  async loadData(): Promise<unknown> {
    return null;
  }
  async saveData(_d: unknown): Promise<void> {}
  addSettingTab(): void {}
  addRibbonIcon(): unknown {
    return {};
  }
  addCommand(): unknown {
    return {};
  }
  registerMarkdownCodeBlockProcessor(
    _lang: string,
    cb: (source: string, el: HTMLElement, ctx: unknown) => void
  ): void {
    (globalThis as Record<string, unknown>).__gdProcessor = cb;
  }
}

export class PluginSettingTab {
  containerEl = null as unknown as HTMLElement;
  constructor(public app: unknown, public plugin: unknown) {}
}

export class Setting {
  constructor(public containerEl: unknown) {}
  setName(): this { return this; }
  setDesc(): this { return this; }
  setHeading(): this { return this; }
  addText(): this { return this; }
}

export class TextComponent {
  inputEl: HTMLInputElement;
  constructor(containerEl: HTMLElement) {
    this.inputEl = containerEl.ownerDocument.createElement("input");
  }
  setPlaceholder(): this { return this; }
  setValue(): this { return this; }
  onChange(): this { return this; }
}

export class MenuItem {
  title = "";
  checked = false;
  disabled = false;
  action: (() => void) | null = null;
  setTitle(t: string): this { this.title = t; return this; }
  setChecked(v = true): this { this.checked = v; return this; }
  setDisabled(v = true): this { this.disabled = v; return this; }
  onClick(fn: () => void): this { this.action = fn; return this; }
}

export class Menu {
  static last: Menu | null = null;
  items: MenuItem[] = [];
  constructor() { Menu.last = this; }
  addItem(cb: (item: MenuItem) => unknown): this {
    const it = new MenuItem();
    cb(it);
    this.items.push(it);
    return this;
  }
  addSeparator(): this { return this; }
  showAtMouseEvent(): this { return this; }
}

export class MarkdownView {
  containerEl = null as unknown as HTMLElement;
}

export class App {}

