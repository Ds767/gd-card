/**
 * 基准专用桩：parseYaml 把首次结果缓存起来，用来扣掉 YAML 引擎的耗时，
 * 只留下「插件自己的循环/字符串处理」成本。
 */
import { parse, stringify } from "yaml";

const cache = new Map<string, unknown>();

export function parseYaml(src: string) {
  const hit = cache.get(src);
  if (hit !== undefined) return hit;
  const v = parse(src);
  cache.set(src, v);
  return v;
}

export function stringifyYaml(v: unknown) {
  return stringify(v, { lineWidth: 0 });
}

export function normalizePath(p: string): string {
  return String(p || "")
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^\/|\/$/g, "");
}

export class Modal {
  constructor(public app: unknown) {}
  open() {}
  close() {}
}
export class Notice {
  constructor(public message: string) {}
}
export class TFile {
  path = "";
  basename = "";
  extension = "md";
  parent: unknown = null;
  stat = { mtime: 0 };
}
