/* 愿望清单的数据模型：纯函数，不访问 nt，便于测试和在各页面、后台复用。 */
import type { Card, SidebarContent } from "@nexttodo/plugin";

export type Lang = "zh" | "en";
/** 分类标识：内置分类是 buy/go/learn/do/other，自定义分类直接用用户写的名称。 */
export type WishCategory = string;
export type WishStatus = "active" | "done" | "dropped";
export type StatusFilter = "all" | WishStatus;
export type CategoryFilter = "all" | string;
export type SortKey = "recent" | "stars" | "progress";

export interface Wish {
  v: 1;
  id: string;
  title: string;
  note: string;
  category: WishCategory;
  stars: number;
  /** 实现进度 0–100 的整数百分比。数值型愿望由 current / target 自动计算。 */
  progress: number;
  /** 是否用数值方式记录进度（目标值 / 累计值 / 变动值）。 */
  numeric: boolean;
  /** 目标值；仅 numeric 为 true 时大于 0。 */
  target: number;
  /** 累计值；仅 numeric 为 true 时使用。 */
  current: number;
  status: WishStatus;
  createdAt: number;
  updatedAt: number;
  /** 实现的本地日期 YYYY-MM-DD；仅 status 为 done 时有值。 */
  doneAt: string | null;
}

export interface WishConfig {
  v: 2;
  /** 是否发布愿望卡片（供桌面小组件、菜单栏小窗和其他插件展示），默认关闭。 */
  cards: boolean;
  /** 可选分类：默认 buy / go / learn（想买、想去、想学），其余为用户自定义名称。 */
  categories: string[];
}

export interface UiPrefs {
  status: StatusFilter;
  category: CategoryFilter;
  sort: SortKey;
}

export const MAX_TITLE = 80;
export const MAX_NOTE = 500;
export const MAX_PROGRESS = 100;
export const PROGRESS_STEP = 5;
export const MAX_CATEGORIES = 12;
export const MAX_CATEGORY_LEN = 12;

export const WISH_PREFIX = "wish:";
export const CONFIG_KEY = "config";
export const UI_KEY = "ui";
export const CARD_NAME = "wishlist";
export const PAGE_ID = "wishlist";

export const BUILTIN_CATEGORIES: readonly { id: string; zh: string; en: string }[] = [
  { id: "buy", zh: "想买", en: "To buy" },
  { id: "go", zh: "想去", en: "To visit" },
  { id: "learn", zh: "想学", en: "To learn" },
  { id: "do", zh: "想做", en: "To do" },
  { id: "other", zh: "其他", en: "Other" },
];
export const BUILTIN_CATEGORY_IDS: readonly string[] = BUILTIN_CATEGORIES.map((c) => c.id);
/** 默认只保留前三个分类：想买、想去、想学。 */
export const DEFAULT_CATEGORY_IDS: readonly string[] = ["buy", "go", "learn"];
export const DEFAULT_CATEGORIES: readonly string[] = [...DEFAULT_CATEGORY_IDS];

export const STATUS_IDS: readonly WishStatus[] = ["active", "done", "dropped"];
export const SORT_IDS: readonly SortKey[] = ["recent", "stars", "progress"];

export const DEFAULT_CONFIG: WishConfig = { v: 2, cards: false, categories: [...DEFAULT_CATEGORIES] };
export const DEFAULT_UI: UiPrefs = { status: "all", category: "all", sort: "recent" };

/** 内置分类按当前语言显示，自定义分类原样显示。 */
export function categoryLabel(id: string, lang: Lang): string {
  const meta = BUILTIN_CATEGORIES.find((c) => c.id === id);
  return meta ? meta[lang] : id;
}

/** 把设置里填的分类整理成合法列表：去空白、按显示名去重、限制长度和数量；空列表回退默认三个。 */
export function normalizeCategories(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...DEFAULT_CATEGORIES];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const value = item.trim().slice(0, MAX_CATEGORY_LEN);
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
    if (out.length >= MAX_CATEGORIES) break;
  }
  return out.length > 0 ? out : [...DEFAULT_CATEGORIES];
}

/** 列表筛选用：设置里的分类在前，再补上旧愿望里还留着、但设置里已删掉的分类。 */
export function availableCategories(
  categories: readonly string[],
  extra: readonly string[],
  lang: Lang,
): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  const seen = new Set<string>();
  const add = (value: string): void => {
    if (!value || seen.has(value)) return;
    seen.add(value);
    out.push({ value, label: categoryLabel(value, lang) });
  };
  for (const c of normalizeCategories(categories)) add(c);
  for (const value of extra) add(value);
  return out;
}

export function statusLabel(status: WishStatus, lang: Lang): string {
  const zh = lang === "zh";
  if (status === "done") return zh ? "已实现" : "Achieved";
  if (status === "dropped") return zh ? "已放弃" : "Let go";
  return zh ? "愿望中" : "Wishing";
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 本地日期 YYYY-MM-DD，不用 toISOString()（它是 UTC）。 */
export function dayOf(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayStr(now = Date.now()): string {
  return dayOf(now);
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const asString = (v: unknown): string => (typeof v === "string" ? v : "");

const asFinite = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** 数值型进度：累计值 ÷ 目标值，限制在 0–100 的整数百分比。 */
export function progressFromNumbers(current: number, target: number): number {
  if (!Number.isFinite(current) || !Number.isFinite(target) || target <= 0) return 0;
  return clampProgress((current / target) * 100);
}

/** 数值保留两位小数，避免 0.1 + 0.2 之类的浮点尾巴。 */
export function roundNumber(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return clamp(Math.round(value), 0, MAX_PROGRESS);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const asDay = (v: unknown): string | null =>
  typeof v === "string" && DATE_RE.test(v) ? v : null;

/** 把存储里的原始值整理成合法的愿望；无法识别时返回 null（当作没有这条）。
 * 兼容 1.0.1 之前的旧数据：旧版有 target / saved 时按已攒比例折算进度，旧版 done 无数据时记 100%。 */
export function normalizeWish(raw: unknown, keyId: string): Wish | null {
  if (!isObject(raw)) return null;
  const id = (keyId || asString(raw.id)).trim();
  if (!id) return null;
  const title = asString(raw.title).trim().slice(0, MAX_TITLE);
  if (!title) return null;
  const rawCategory = asString(raw.category).trim().slice(0, MAX_CATEGORY_LEN);
  const category: WishCategory = rawCategory || "other";
  const stars = clamp(Math.round(asFinite(raw.stars) ?? 3), 1, 5);
  const status: WishStatus =
    raw.status === "done" || raw.status === "dropped" ? raw.status : "active";
  const rawTarget = asFinite(raw.target);
  const rawCurrent = asFinite(raw.current);
  const numeric = raw.numeric === true && rawTarget !== null && rawTarget > 0;
  const target = numeric ? roundNumber(rawTarget) : 0;
  let current = numeric && rawCurrent !== null ? roundNumber(Math.max(0, rawCurrent)) : 0;
  if (status === "done" && numeric) current = Math.max(current, target);
  let progress: number;
  const rawProgress = asFinite(raw.progress);
  if (numeric) {
    progress = status === "done" ? MAX_PROGRESS : progressFromNumbers(current, target);
  } else if (rawProgress !== null) {
    progress = clampProgress(rawProgress);
  } else {
    const rawSaved = asFinite(raw.saved);
    if (rawTarget !== null && rawTarget > 0 && rawSaved !== null && rawSaved > 0) {
      progress = clampProgress((rawSaved / rawTarget) * 100);
    } else {
      progress = status === "done" ? MAX_PROGRESS : 0;
    }
  }
  const updatedAt = asFinite(raw.updatedAt) ?? asFinite(raw.createdAt) ?? 0;
  const createdAt = asFinite(raw.createdAt) ?? updatedAt;
  const doneAt =
    status === "done"
      ? (asDay(raw.doneAt) ?? (updatedAt > 0 ? dayOf(updatedAt) : null))
      : null;
  return {
    v: 1,
    id,
    title,
    note: asString(raw.note).slice(0, MAX_NOTE),
    category,
    stars,
    progress,
    numeric,
    target,
    current,
    status,
    createdAt,
    updatedAt,
    doneAt,
  };
}

export function normalizeConfig(raw: unknown): WishConfig {
  if (!isObject(raw)) return { ...DEFAULT_CONFIG, categories: [...DEFAULT_CONFIG.categories] };
  return {
    v: 2,
    cards: raw.cards === true,
    categories: normalizeCategories(raw.categories),
  };
}

export function normalizeUi(raw: unknown): UiPrefs {
  if (!isObject(raw)) return { ...DEFAULT_UI };
  const status = (["all", ...STATUS_IDS] as readonly string[]).includes(asString(raw.status))
    ? (raw.status as StatusFilter)
    : DEFAULT_UI.status;
  const rawCategory = asString(raw.category).trim().slice(0, MAX_CATEGORY_LEN);
  const category: CategoryFilter = rawCategory || DEFAULT_UI.category;
  const sort = (SORT_IDS as readonly string[]).includes(asString(raw.sort))
    ? (raw.sort as SortKey)
    : DEFAULT_UI.sort;
  return { status, category, sort };
}

/** 进度 0..1，供进度条和排序用。 */
export function progressOf(w: Wish): number {
  return clamp(w.progress / MAX_PROGRESS, 0, 1);
}

export interface WishStats {
  total: number;
  active: number;
  done: number;
  dropped: number;
  /** 愿望中愿望的平均进度（0–100 整数）；没有愿望中愿望时为 0。 */
  avgProgress: number;
  /** 已实现数 / 总数。 */
  ratio: number;
}

export function statsOf(wishes: readonly Wish[]): WishStats {
  let active = 0;
  let done = 0;
  let dropped = 0;
  let progressSum = 0;
  for (const w of wishes) {
    if (w.status === "done") {
      done += 1;
    } else if (w.status === "dropped") {
      dropped += 1;
    } else {
      active += 1;
      progressSum += w.progress;
    }
  }
  const total = wishes.length;
  return {
    total,
    active,
    done,
    dropped,
    avgProgress: active > 0 ? Math.round(progressSum / active) : 0,
    ratio: total > 0 ? done / total : 0,
  };
}

function compareWishes(sort: SortKey): (a: Wish, b: Wish) => number {
  switch (sort) {
    case "stars":
      return (a, b) => b.stars - a.stars || b.createdAt - a.createdAt || a.id.localeCompare(b.id);
    case "progress":
      return (a, b) =>
        b.progress - a.progress ||
        b.stars - a.stars ||
        b.createdAt - a.createdAt ||
        a.id.localeCompare(b.id);
    case "recent":
    default:
      return (a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id);
  }
}

/** 列表显示用：先按筛选，再按所选方式排序。 */
export function visibleWishes(wishes: readonly Wish[], prefs: UiPrefs, query: string): Wish[] {
  const q = query.trim().toLowerCase();
  const filtered = wishes.filter((w) => {
    if (prefs.status !== "all" && w.status !== prefs.status) return false;
    if (prefs.category !== "all" && w.category !== prefs.category) return false;
    if (
      q &&
      !w.title.toLowerCase().includes(q) &&
      !w.note.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });
  return filtered.sort(compareWishes(prefs.sort));
}

/** 按字符数截断，不切开代理对。 */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, "") + "…";
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) =>
    ch === "&" ? "&amp;" : ch === "<" ? "&lt;" : ch === ">" ? "&gt;" : ch === '"' ? "&quot;" : "&#39;",
  );
}

/** 列表里的愿望标题朗读文本：去掉换行，便于读屏。 */
export function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function sidebarOf(wishes: readonly Wish[]): SidebarContent | null {
  if (wishes.length === 0) return null;
  const done = wishes.filter((w) => w.status === "done").length;
  return { value: `${done}/${wishes.length}` };
}

const utf8Bytes = (text: string): number => {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
  }
  return bytes;
};

const plainNum = (n: number): string => String(Number.isInteger(n) ? n : Math.round(n * 100) / 100);

/** 其他插件 / 小组件里展示的愿望卡片（≤16 KB HTML，只用被允许的标签和主题变量）。
 * 除了总览，还列出全部未完成（愿望中）的愿望，按心愿值和创建时间排序；只有未完成愿望多到 HTML 接近 16 KB 时才截断并注明剩余数量。 */
export function buildWishCard(wishes: readonly Wish[], lang: Lang): Card {
  const zh = lang === "zh";
  const stats = statsOf(wishes);
  const total = stats.total;
  const pct = total > 0 ? Math.round(stats.ratio * 100) : 0;
  const name = zh ? "愿望清单" : "MyList100";
  const value = `${stats.done}/${total}`;
  const text = zh
    ? total === 0
      ? "还没有愿望，去写下第一个吧"
      : `已实现 ${stats.done} 个愿望，还有 ${stats.active} 个在路上`
    : total === 0
      ? "No wishes yet. Write down your first one."
      : `${stats.done} wish${stats.done === 1 ? "" : "es"} achieved, ${stats.active} still on the way`;

  const summary =
    zh
      ? `已实现 ${stats.done} · 愿望中 ${stats.active}${stats.dropped > 0 ? ` · 已放弃 ${stats.dropped}` : ""} · 共 ${total}`
      : `Achieved ${stats.done} · Wishing ${stats.active}${stats.dropped > 0 ? ` · Let go ${stats.dropped}` : ""} · ${total} total`;

  const head =
    `<div class="wl-card">` +
    `<div class="wl-head"><span class="wl-name">${escapeHtml(name)}</span><span class="wl-value">${value}</span></div>` +
    `<div class="wl-bar" aria-hidden="true"><span class="wl-fill" style="width:${pct}%"></span></div>` +
    `<div class="wl-line">${escapeHtml(summary)}</div>`;

  if (total === 0) {
    return { title: name, text, value, progress: 0, html: `${head}<div class="wl-more">${escapeHtml(zh ? "还没有愿望" : "No wishes yet")}</div></div>` };
  }

  const activeWishes = wishes
    .filter((w) => w.status === "active")
    .sort(
      (a, b) =>
        b.stars - a.stars ||
        (b.createdAt || 0) - (a.createdAt || 0) ||
        a.id.localeCompare(b.id),
    );

  const itemHtml = (w: Wish): string => {
    const stars = "★".repeat(w.stars);
    const progressText =
      w.numeric && w.target > 0
        ? zh
          ? `累计 ${plainNum(w.current)} / 目标 ${plainNum(w.target)} · ${w.progress}%`
          : `${plainNum(w.current)} / ${plainNum(w.target)} · ${w.progress}%`
        : zh
          ? `进度 ${w.progress}%`
          : `Progress ${w.progress}%`;
    return (
      `<div class="wl-item ${w.status}">` +
      `<div class="wl-item-head"><span class="wl-item-title">${escapeHtml(clip(oneLine(w.title), 24))}</span>` +
      `<span class="wl-item-stars">${stars}</span></div>` +
      `<div class="wl-item-meta"><span class="wl-item-cat">${escapeHtml(categoryLabel(w.category, zh ? "zh" : "en"))}</span>` +
      `<span class="wl-item-dot">·</span><span class="wl-item-prog">${escapeHtml(progressText)}</span></div>` +
      `</div>`
    );
  };

  const budget = 15000;
  const rows: string[] = [];
  let used = utf8Bytes(head);
  if (activeWishes.length === 0) {
    return {
      title: name,
      text,
      value,
      progress: stats.ratio,
      html: `${head}<div class="wl-more">${escapeHtml(zh ? "没有未完成的愿望" : "No unfinished wishes")}</div></div>`,
    };
  }
  for (const w of activeWishes) {
    const item = itemHtml(w);
    const size = utf8Bytes(item);
    if (rows.length > 0 && used + size > budget) break;
    rows.push(item);
    used += size;
  }
  const hidden = activeWishes.length - rows.length;
  const moreHtml =
    hidden > 0
      ? `<div class="wl-more">${escapeHtml(zh ? `另有 ${hidden} 个未完成愿望未显示` : `${hidden} more unfinished wishes not shown`)}</div>`
      : "";
  return {
    title: name,
    text,
    value,
    progress: stats.ratio,
    html: `${head}<div class="wl-list">${rows.join("")}</div>${moreHtml}</div>`,
  };
}
