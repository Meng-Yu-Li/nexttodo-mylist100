/* 存储与装饰（侧栏计数、愿望卡片）的读写；每个愿望一个键，配置和本机界面偏好各一个键。 */
import type { Json } from "@nexttodo/plugin";
import {
  CARD_NAME,
  CONFIG_KEY,
  DEFAULT_UI,
  PAGE_ID,
  UI_KEY,
  WISH_PREFIX,
  buildWishCard,
  normalizeConfig,
  normalizeUi,
  normalizeWish,
  sidebarOf,
  type Lang,
  type UiPrefs,
  type Wish,
  type WishConfig,
} from "./model";

const toJson = (value: unknown): NonNullable<Json> =>
  JSON.parse(JSON.stringify(value)) as NonNullable<Json>;

export function langNow(): Lang {
  return nt.context.language === "en" ? "en" : "zh";
}

/** 读取全部愿望与配置。损坏或无法识别的记录会被跳过，不影响其它愿望。 */
export async function loadAll(): Promise<{ wishes: Wish[]; config: WishConfig }> {
  const keys = (await nt.storage.keys()).filter((key) => key.startsWith(WISH_PREFIX));
  const [configRaw, ...values] = await Promise.all([
    nt.storage.get(CONFIG_KEY),
    ...keys.map((key) => nt.storage.get(key)),
  ]);
  const wishes: Wish[] = [];
  const seen = new Set<string>();
  keys.forEach((key, index) => {
    const keyId = key.slice(WISH_PREFIX.length);
    const wish = normalizeWish(values[index], keyId);
    if (wish && !seen.has(wish.id)) {
      seen.add(wish.id);
      wishes.push(wish);
    }
  });
  return { wishes, config: normalizeConfig(configRaw) };
}

export async function saveWish(wish: Wish): Promise<void> {
  await nt.storage.set(WISH_PREFIX + wish.id, toJson(wish));
}

export async function deleteWish(id: string): Promise<void> {
  await nt.storage.remove(WISH_PREFIX + id);
}

export async function loadConfig(): Promise<WishConfig> {
  return normalizeConfig(await nt.storage.get(CONFIG_KEY));
}

export async function saveConfig(config: WishConfig): Promise<void> {
  await nt.storage.set(CONFIG_KEY, toJson(config));
}

/** 本机界面偏好（筛选、分类、排序），只在这台设备上，不需要同步。 */
export async function loadUi(): Promise<UiPrefs> {
  try {
    const stored = await nt.device.storage.get(UI_KEY);
    return normalizeUi(stored);
  } catch {
    return { ...DEFAULT_UI };
  }
}

export async function saveUi(prefs: UiPrefs): Promise<void> {
  try {
    await nt.device.storage.set(UI_KEY, toJson(prefs));
  } catch {
    // 只是本机偏好，存不下也不影响使用。
  }
}

async function syncSidebar(wishes: readonly Wish[]): Promise<void> {
  try {
    const next = sidebarOf(wishes);
    const prev = await nt.sidebar.get(PAGE_ID);
    const prevValue = prev?.value ?? null;
    const nextValue = next?.value ?? null;
    if (prevValue === nextValue && (next !== null || prev === null)) return;
    await nt.sidebar.set(PAGE_ID, next);
  } catch {
    // 侧栏计数是附加内容，宿主不支持时照常使用插件。
  }
}

async function syncCard(wishes: readonly Wish[], config: WishConfig, lang: Lang): Promise<void> {
  try {
    const list = await nt.cards.list();
    const existing = list.find((entry) => entry.name === CARD_NAME)?.card;
    if (!config.cards) {
      if (existing) await nt.cards.set(CARD_NAME, null);
      return;
    }
    const next = buildWishCard(wishes, lang);
    const same =
      existing !== undefined &&
      existing.title === next.title &&
      existing.text === next.text &&
      existing.value === next.value &&
      existing.progress === next.progress &&
      existing.html === next.html;
    if (!same) await nt.cards.set(CARD_NAME, next);
  } catch {
    // 卡片写入受频率限制，失败时后台下一轮会再对齐。
  }
}

/** 按已知数据更新侧栏计数和卡片（只写有变化的部分）。 */
export async function pushDecorations(
  wishes: readonly Wish[],
  config: WishConfig,
  lang: Lang,
): Promise<void> {
  await Promise.allSettled([syncSidebar(wishes), syncCard(wishes, config, lang)]);
}

/** 从存储重新读取后再对齐，供后台定时兜底、设置页和 agent 动作调用。 */
export async function refreshDecorations(): Promise<void> {
  try {
    const { wishes, config } = await loadAll();
    await pushDecorations(wishes, config, langNow());
  } catch {
    // 读取失败时等下一轮。
  }
}

export function errorCode(error: unknown): string | undefined {
  if (error && typeof error === "object" && "code" in error) {
    return String((error as { code?: unknown }).code);
  }
  return undefined;
}