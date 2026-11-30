/**
 * 测试用的 DOM 环境：jsdom + Obsidian 对 HTMLElement 的扩展方法。
 * 供 input.ts / library.ts 复用，保证两边测的是同一套近似行为。
 */
import { JSDOM } from "jsdom";

export const win = new JSDOM("<!doctype html><html><body></body></html>", {
  pretendToBeVisual: true,
}).window as unknown as Window & typeof globalThis;

const g = globalThis as unknown as Record<string, unknown>;
g.window = win;
g.document = win.document;
g.DOMParser = (win as unknown as Record<string, unknown>).DOMParser;
g.Node = (win as unknown as Record<string, unknown>).Node;
g.Event = win.Event;

/* jsdom 缺的两个属性，按标签近似 */
Object.defineProperty(win.HTMLElement.prototype, "innerText", {
  configurable: true,
  get(this: HTMLElement) { return this.textContent ?? ""; },
  set(this: HTMLElement, v: string) { this.textContent = v; },
});
Object.defineProperty(win.HTMLElement.prototype, "isContentEditable", {
  configurable: true,
  get(this: HTMLElement) { return this.getAttribute("contenteditable") === "true"; },
});

/* Obsidian 给 HTMLElement 扩的方法，补最小实现 */
type ElOpts = { cls?: string; text?: string };

function make(parent: HTMLElement, tag: string, o?: ElOpts | string): HTMLElement {
  const el = parent.ownerDocument.createElement(tag);
  if (typeof o === "string") el.className = o;
  else if (o) {
    if (o.cls) el.className = o.cls;
    if (o.text !== undefined) el.textContent = o.text;
  }
  parent.appendChild(el);
  return el;
}

const H = win.HTMLElement.prototype as unknown as Record<string, unknown>;
H.empty = function (this: HTMLElement) {
  while (this.firstChild) this.removeChild(this.firstChild);
};
H.createDiv = function (this: HTMLElement, o?: ElOpts | string) { return make(this, "div", o); };
H.createSpan = function (this: HTMLElement, o?: ElOpts | string) { return make(this, "span", o); };
H.createEl = function (this: HTMLElement, tag: string, o?: ElOpts | string) { return make(this, tag, o); };
H.setText = function (this: HTMLElement, t: string) { this.textContent = t; };
H.appendText = function (this: HTMLElement, t: string) { this.appendChild(this.ownerDocument.createTextNode(t)); };
H.toggleClass = function (this: HTMLElement, c: string, v: boolean) { this.classList.toggle(c, v); };
H.addClass = function (this: HTMLElement, c: string) { this.classList.add(c); };
H.removeClass = function (this: HTMLElement, c: string) { this.classList.remove(c); };

/** Obsidian 的全局 createDiv / createEl：建出来的是游离节点，不挂到 body */
function detached(tag: string, o?: ElOpts | string): HTMLElement {
  const el = win.document.createElement(tag);
  if (typeof o === "string") el.className = o;
  else if (o) {
    if (o.cls) el.className = o.cls;
    if (o.text !== undefined) el.textContent = o.text;
  }
  return el;
}
g.createDiv = (o?: ElOpts | string) => detached("div", o);
g.createSpan = (o?: ElOpts | string) => detached("span", o);
g.createEl = (tag: string, o?: ElOpts | string) => detached(tag, o);

/** 手动驱动的 requestAnimationFrame 队列：跑测试时可以决定什么时候「过一帧」 */
export const frames: FrameRequestCallback[] = [];
(win as unknown as Record<string, unknown>).requestAnimationFrame = (cb: FrameRequestCallback): number => {
  frames.push(cb);
  return frames.length;
};
export function flushFrames(): void {
  while (frames.length) frames.shift()?.(0);
}
