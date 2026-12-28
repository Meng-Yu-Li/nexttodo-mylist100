/* 给 agent 经 MCP / 命令行调用的动作：wishlist、add_wish、update_wish、set_wish_status、delete_wish。
 * 改动用与页面相同的存储读写，并且在动作返回前完成。 */
import type { Json } from "@nexttodo/plugin";
import {
  MAX_CATEGORY_LEN,
  MAX_NOTE,
  MAX_PROGRESS,
  MAX_TITLE,
  availableCategories,
  categoryLabel,
  clampProgress,
  roundNumber,
  dayOf,
  statsOf,
  todayStr,
  visibleWishes,
  type Lang,
  type Wish,
  type WishConfig,
  type WishStatus,
} from "./model";
import { deleteWish, langNow, loadAll, refreshDecorations, saveWish } from "./store";

type Args = { [key: string]: Json };

const say = (zhValue: string, enValue: string): string => (langNow() === "zh" ? zhValue : enValue);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function packWish(w: Wish, lang: Lang): Json {
  return {
    id: w.id,
    title: w.title,
    category: w.category,
    category_label: categoryLabel(w.category, lang),
    stars: w.stars,
    progress: w.progress,
    numeric: w.numeric,
    target: w.target,
    current: w.current,
    note: w.note,
    status: w.status,
    created_at: w.createdAt > 0 ? dayOf(w.createdAt) : null,
    done_at: w.doneAt,
    updated_at: w.updatedAt > 0 ? dayOf(w.updatedAt) : null,
  };
}

function resolveWish(wishes: readonly Wish[], ref: Json | undefined): Wish {
  const key = typeof ref === "string" ? ref.trim() : "";
  if (!key) throw new Error(say("缺少 wish 参数：愿望的 ID 或标题。", "Missing wish: the wish's ID or title."));
  const byId = wishes.find((w) => w.id === key);
  if (byId) return byId;
  const lower = key.toLowerCase();
  const byTitle = wishes.filter((w) => w.title.trim().toLowerCase() === lower);
  if (byTitle.length === 1) return byTitle[0]!;
  if (byTitle.length > 1) {
    throw new Error(
      say(
        `有 ${byTitle.length} 个愿望都叫「${key}」，请先用 wishlist 查到 ID，再把 ID 传进 wish。`,
        `${byTitle.length} wishes are titled “${key}”; use wishlist to find the ID and pass it as wish.`,
      ),
    );
  }
  throw new Error(
    say(
      `没找到愿望「${key}」，请先用 wishlist 查看可用的 ID 和标题。`,
      `No wish “${key}” was found; use wishlist to see available IDs and titles.`,
    ),
  );
}

/** 把参数里的分类换成存储值：接受分类标识（buy 等）或当前语言下的显示名（想买等），也接受自定义分类名。 */
function matchCategory(
  value: string,
  categories: readonly string[],
  extra: readonly string[],
  lang: Lang,
): string | null {
  const wanted = value.trim().slice(0, MAX_CATEGORY_LEN);
  if (!wanted) return null;
  const choices = availableCategories(categories, extra, lang);
  const lower = wanted.toLowerCase();
  const hit = choices.find((c) => c.value === wanted || c.label.toLowerCase() === lower);
  return hit ? hit.value : null;
}

function categoryNames(categories: readonly string[], extra: readonly string[], lang: Lang): string {
  return availableCategories(categories, extra, lang)
    .map((c) => (c.value === c.label ? c.label : `${c.label}（${c.value}）`))
    .join(lang === "zh" ? "、" : ", ");
}

function readCategory(
  value: Json | undefined,
  config: WishConfig,
  lang: Lang,
  current?: string,
): string {
  const extra = current ? [current] : [];
  if (value === undefined) {
    return current ?? availableCategories(config.categories, [], lang)[0]?.value ?? "other";
  }
  if (typeof value !== "string") {
    throw new Error(
      say(`category 须是字符串，可用：${categoryNames(config.categories, extra, lang)}。`, `category must be a string; available: ${categoryNames(config.categories, extra, lang)}.`),
    );
  }
  const matched = matchCategory(value, config.categories, extra, lang);
  if (!matched) {
    throw new Error(
      say(
        `没有分类「${value}」，可用分类：${categoryNames(config.categories, extra, lang)}；也可以在页面“设置 → 愿望清单”里新增分类。`,
        `No category “${value}”. Available: ${categoryNames(config.categories, extra, lang)}. You can add categories in Settings → MyList100.`,
      ),
    );
  }
  return matched;
}

function readStars(value: Json | undefined, current = 3): number {
  if (value === undefined) return current;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 5) {
    throw new Error(say("stars 须是 1 到 5 的整数。", "stars must be an integer from 1 to 5."));
  }
  return value;
}

function readProgress(value: Json | undefined, current = 0): number {
  if (value === undefined) return current;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > MAX_PROGRESS) {
    throw new Error(
      say(`progress 须是 0 到 ${MAX_PROGRESS} 的整数（百分比）。`, `progress must be an integer from 0 to ${MAX_PROGRESS} (percent).`),
    );
  }
  return clampProgress(value);
}

function readNote(value: Json | undefined, current: string): string {
  if (value === undefined) return current;
  if (typeof value !== "string") throw new Error(say("note 须是字符串。", "note must be a string."));
  if (value.length > MAX_NOTE) throw new Error(say(`note 最多 ${MAX_NOTE} 个字符。`, `note can be at most ${MAX_NOTE} characters.`));
  return value.trim();
}

function readTitle(value: Json | undefined): string {
  if (typeof value !== "string") throw new Error(say("title 须是非空字符串。", "title must be a non-empty string."));
  const title = value.trim();
  if (!title) throw new Error(say("title 不能为空。", "title can't be empty."));
  if (title.length > MAX_TITLE) throw new Error(say(`title 最多 ${MAX_TITLE} 个字符。`, `title can be at most ${MAX_TITLE} characters.`));
  return title;
}

async function handleWishlist(args: Args): Promise<Json> {
  const lang = langNow();
  const { wishes, config } = await loadAll();
  const status = args.status === undefined ? "all" : args.status;
  if (status !== "all" && status !== "active" && status !== "done" && status !== "dropped") {
    throw new Error(say("status 须是 all、active、done 或 dropped。", "status must be all, active, done or dropped."));
  }
  let category = "all";
  if (args.category !== undefined && args.category !== "all") {
    if (typeof args.category !== "string") {
      throw new Error(say("category 须是字符串或 all。", "category must be a string or all."));
    }
    const matchedCategory = matchCategory(args.category, config.categories, wishes.map((w) => w.category), lang);
    if (!matchedCategory) {
      throw new Error(
        say(
          `没有分类「${args.category}」，可用分类：${categoryNames(config.categories, wishes.map((w) => w.category), lang)} 或 all。`,
          `No category “${args.category}”. Available: ${categoryNames(config.categories, wishes.map((w) => w.category), lang)} or all.`,
        ),
      );
    }
    category = matchedCategory;
  }
  if (args.query !== undefined && typeof args.query !== "string") {
    throw new Error(say("query 须是字符串。", "query must be a string."));
  }
  const matched = visibleWishes(
    wishes,
    { status, category, sort: "recent" },
    typeof args.query === "string" ? args.query : "",
  );
  const stats = statsOf(wishes);
  const categories = availableCategories(config.categories, wishes.map((w) => w.category), lang).map((c) => ({
    value: c.value,
    label: c.label,
  }));
  return {
    counts: { total: stats.total, active: stats.active, done: stats.done, dropped: stats.dropped },
    avg_progress: stats.avgProgress,
    categories,
    items: matched.map((w) => packWish(w, lang)),
  };
}

async function handleAddWish(args: Args): Promise<Json> {
  const lang = langNow();
  const title = readTitle(args.title);
  const { config } = await loadAll();
  const category = readCategory(args.category, config, lang);
  const stars = readStars(args.stars);
  const progress = readProgress(args.progress, 0);
  const note = readNote(args.note, "");
  const now = Date.now();
  const wish: Wish = {
    v: 1,
    id: nt.id(),
    title,
    note,
    category,
    stars,
    progress,
    numeric: false,
    target: 0,
    current: 0,
    status: "active",
    createdAt: now,
    updatedAt: now,
    doneAt: null,
  };
  await saveWish(wish);
  await refreshDecorations();
  return { ok: true, wish: packWish(wish, lang) };
}

async function handleUpdateWish(args: Args): Promise<Json> {
  const lang = langNow();
  const { wishes, config } = await loadAll();
  const current = resolveWish(wishes, args.wish);
  const next: Wish = { ...current };
  if (args.title !== undefined) next.title = readTitle(args.title);
  if (args.category !== undefined) next.category = readCategory(args.category, config, lang, current.category);
  if (args.stars !== undefined) next.stars = readStars(args.stars, current.stars);
  if (args.progress !== undefined) {
    next.progress = readProgress(args.progress, current.progress);
    if (next.numeric && next.target > 0) {
      next.current = roundNumber((next.target * next.progress) / 100);
    }
  }
  if (args.note !== undefined) next.note = readNote(args.note, current.note);
  next.updatedAt = Date.now();
  await saveWish(next);
  await refreshDecorations();
  return { ok: true, wish: packWish(next, lang) };
}

async function handleSetStatus(args: Args): Promise<Json> {
  const lang = langNow();
  const { wishes } = await loadAll();
  const current = resolveWish(wishes, args.wish);
  const status = args.status;
  if (status !== "active" && status !== "done" && status !== "dropped") {
    throw new Error(say("status 须是 active、done 或 dropped。", "status must be active, done or dropped."));
  }
  let doneAt: string | null = null;
  if (status === "done") {
    if (args.done_at !== undefined) {
      if (typeof args.done_at !== "string" || !DATE_RE.test(args.done_at)) {
        throw new Error(say("done_at 须是 YYYY-MM-DD 日期。", "done_at must be a YYYY-MM-DD date."));
      }
      doneAt = args.done_at;
    } else {
      doneAt = todayStr();
    }
  }
  const next: Wish = {
    ...current,
    status: status as WishStatus,
    progress: status === "done" ? MAX_PROGRESS : current.progress,
    current: status === "done" && current.numeric ? Math.max(current.current, current.target) : current.current,
    doneAt,
    updatedAt: Date.now(),
  };
  await saveWish(next);
  await refreshDecorations();
  return { ok: true, wish: packWish(next, lang) };
}

async function handleDeleteWish(args: Args): Promise<Json> {
  const { wishes } = await loadAll();
  const current = resolveWish(wishes, args.wish);
  await deleteWish(current.id);
  await refreshDecorations();
  return { ok: true, deleted: current.id, title: current.title };
}

export function setupActions(): void {
  nt.actions.handle("wishlist", handleWishlist);
  nt.actions.handle("add_wish", handleAddWish);
  nt.actions.handle("update_wish", handleUpdateWish);
  nt.actions.handle("set_wish_status", handleSetStatus);
  nt.actions.handle("delete_wish", handleDeleteWish);
}