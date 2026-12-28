import "./style.css";
import {
  DEFAULT_CONFIG,
  DEFAULT_UI,
  MAX_CATEGORY_LEN,
  MAX_NOTE,
  MAX_PROGRESS,
  MAX_TITLE,
  PROGRESS_STEP,
  STATUS_IDS,
  availableCategories,
  categoryLabel,
  clampProgress,
  progressFromNumbers,
  roundNumber,
  clip,
  escapeHtml,
  statsOf,
  statusLabel,
  todayStr,
  visibleWishes,
  type CategoryFilter,
  type Lang,
  type SortKey,
  type StatusFilter,
  type UiPrefs,
  type Wish,
  type WishConfig,
  type WishStatus,
} from "./model";
import {
  deleteWish,
  errorCode,
  langNow,
  loadAll,
  loadUi,
  refreshDecorations,
  saveUi,
  saveWish,
} from "./store";

type NtSelect = HTMLElement & { value: string };

const app = document.querySelector<HTMLElement>("#app")!;

let lang: Lang = langNow();
let wishes: Wish[] = [];
let config: WishConfig = { ...DEFAULT_CONFIG, categories: [...DEFAULT_CONFIG.categories] };
let ui: UiPrefs = { ...DEFAULT_UI };
let query = "";
let loading = true;
let loadError: string | null = null;
let view: "list" | "form" = "list";
let editingId: string | null = null;
let formStars = 3;
let formBusy = false;
let backDrop: (() => void) | null = null;
let loadSeq = 0;
let listSeq = 0;
let decorTimer: number | undefined;
const pendingIds = new Set<string>();
const datePromises = new Map<string, Promise<string>>();
const dateText = new Map<string, string>();

const zh = (): boolean => lang === "zh";
const t = (zhText: string, enText: string): string => (zh() ? zhText : enText);
const esc = escapeHtml;
const fmtNum = (n: number): string => (Number.isFinite(n) ? String(roundNumber(n)) : "0");
const listAddHtml = (): string => {
  if (wishes.length === 0) return "";
  return `<div class="list-add-wrap"><button id="list-add-btn" class="add-btn list-add-btn" type="button">
    <span class="add-plus" aria-hidden="true">＋</span><span>${esc(t("新愿望", "New wish"))}</span>
  </button></div>`;
};

/* ───────────────────────── 骨架 ───────────────────────── */

app.innerHTML = `
<div class="page">
  <div id="list-view">
    <header class="hero" id="hero"></header>
    <div class="card toolbar">
      <div class="search-row">
        <div class="search-field">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"></circle><path d="M16 16l4.5 4.5"></path></svg>
          <input id="search" class="search-input" type="search" autocomplete="off" spellcheck="false">
        </div>
        <nt-select id="sort-select" class="sort-select"></nt-select>
      </div>
      <div class="chips" id="status-chips" role="group"></div>
      <div class="chips category-chips" id="category-chips" role="group"></div>
    </div>
    <div id="list" class="list"></div>
  </div>
  <section id="form-view" hidden></section>
</div>`;

const listView = app.querySelector<HTMLElement>("#list-view")!;
const formView = app.querySelector<HTMLElement>("#form-view")!;
const heroEl = app.querySelector<HTMLElement>("#hero")!;
const listEl = app.querySelector<HTMLElement>("#list")!;
const searchInput = app.querySelector<HTMLInputElement>("#search")!;
const sortSelect = app.querySelector<NtSelect>("#sort-select")!;
const statusChips = app.querySelector<HTMLElement>("#status-chips")!;
const categoryChips = app.querySelector<HTMLElement>("#category-chips")!;

/* ───────────────────────── 工具 ───────────────────────── */

function errorText(error: unknown): string {
  const code = errorCode(error);
  if (code === "too_fast") return t("操作太快了，请等一分钟再试", "Too many writes at once. Wait a minute and try again.");
  if (code === "forbidden") return t("没有权限执行这个操作", "You don't have permission to do that.");
  if (code === "failed") return t("保存失败，请检查网络后再试", "Couldn't save. Check your connection and try again.");
  return t("操作失败，请稍后再试", "Something went wrong. Try again.");
}

async function toast(message: string): Promise<void> {
  try {
    await nt.ui.toast(message);
  } catch {
    // 提示发不出去不影响操作本身。
  }
}

function playDoneSound(): void {
  try {
    void nt.ui.sound("done").catch(() => {});
  } catch {
    // 没有声音或设备不支持时忽略。
  }
}

function dayText(day: string): Promise<string> {
  let pending = datePromises.get(day);
  if (!pending) {
    pending = Promise.resolve()
      .then(() => nt.format.date(day))
      .then((text) => {
        dateText.set(day, text);
        return text;
      })
      .catch(() => {
        dateText.set(day, day);
        return day;
      });
    datePromises.set(day, pending);
  }
  return pending;
}

function persistUi(): void {
  void saveUi(ui);
}

function scheduleDecorations(): void {
  if (decorTimer !== undefined) window.clearTimeout(decorTimer);
  decorTimer = window.setTimeout(() => {
    decorTimer = undefined;
    void refreshDecorations();
  }, 800);
}

async function writeWish(next: Wish): Promise<boolean> {
  try {
    await saveWish(next);
    if (wishes.some((w) => w.id === next.id)) {
      wishes = wishes.map((w) => (w.id === next.id ? next : w));
    } else {
      wishes = [...wishes, next];
    }
    scheduleDecorations();
    return true;
  } catch (error) {
    await toast(errorText(error));
    return false;
  }
}

/* ───────────────────────── 顶部统计 ───────────────────────── */

function renderHero(): void {
  const stats = statsOf(wishes);
  heroEl.innerHTML = `
    <div class="card summary-card">
      <p class="hero-sub">${esc(t("把想做的事，一个个变成已实现", "Turn what you wish for into what you've done"))}</p>
      <div class="summary-row">
        <div class="summary-main">
          <span class="summary-num">${stats.done}</span>
          <span class="summary-den">/ ${stats.total} ${esc(t("个已实现", "achieved"))}</span>
        </div>
      </div>
      <nt-progress class="summary-progress" value="${stats.ratio}" max="1" aria-label="${esc(t("已实现比例", "Achieved ratio"))}"></nt-progress>
      <div class="summary-meta">
        <span class="meta-item"><i class="dot dot-active" aria-hidden="true"></i>${esc(t("愿望中", "Wishing"))} ${stats.active}</span>
        <span class="meta-item"><i class="dot dot-done" aria-hidden="true"></i>${esc(t("已实现", "Achieved"))} ${stats.done}</span>
      </div>
      ${
        stats.active > 0
          ? `<div class="summary-saving">
              <span class="saving-label">${esc(t("平均进度", "Avg progress"))}</span>
              <nt-progress class="saving-progress" value="${stats.avgProgress}" max="100" aria-label="${esc(t("愿望中平均进度", "Average progress of wishes"))}"></nt-progress>
              <span class="saving-numbers">${stats.avgProgress}%</span>
            </div>`
          : ""
      }
    </div>`;
}

/* ───────────────────────── 工具栏 ───────────────────────── */

function chip(value: string, label: string, on: boolean, kind: "status" | "category"): string {
  return `<nt-chip class="filter-chip" data-${kind}="${esc(value)}"${on ? " selected" : ""} aria-pressed="${on}">${esc(label)}</nt-chip>`;
}

function renderChips(): void {
  const statusOptions: { value: StatusFilter; label: string }[] = [
    { value: "all", label: t("全部", "All") },
    ...STATUS_IDS.map((id) => ({ value: id as StatusFilter, label: statusLabel(id, lang) })),
  ];
  statusChips.innerHTML = statusOptions
    .map((option) => chip(option.value, option.label, ui.status === option.value, "status"))
    .join("");
  const cats = availableCategories(config.categories, wishes.map((w) => w.category), lang);
  if (ui.category !== "all" && !cats.some((c) => c.value === ui.category)) {
    ui = { ...ui, category: "all" };
    persistUi();
  }
  const categoryOptions: { value: CategoryFilter; label: string }[] = [
    { value: "all", label: t("全部分类", "All types") },
    ...cats,
  ];
  categoryChips.innerHTML = categoryOptions
    .map((option) => chip(option.value, option.label, ui.category === option.value, "category"))
    .join("");
}

function renderToolbar(): void {
  const searchLabel = t("搜索愿望", "Search wishes");
  searchInput.placeholder = searchLabel;
  searchInput.setAttribute("aria-label", searchLabel);
  const sortLabel = t("排序", "Sort");
  sortSelect.setAttribute("aria-label", sortLabel);
  const sortOptions: { value: SortKey; label: string }[] = [
    { value: "recent", label: t("最近添加", "Recent") },
    { value: "stars", label: t("心愿值", "Top stars") },
    { value: "progress", label: t("进度", "Progress") },
  ];
  sortSelect.innerHTML = sortOptions
    .map((option) => `<option value="${option.value}">${esc(option.label)}</option>`)
    .join("");
  sortSelect.value = ui.sort;
  renderChips();
}

/* ───────────────────────── 列表 ───────────────────────── */

function wishCardHtml(w: Wish): string {
  const done = w.status === "done";
  const dropped = w.status === "dropped";
  const checkLabel = done
    ? t(`「${w.title}」已实现，点按恢复为愿望中`, `“${w.title}” is achieved; tap to restore to wishing`)
    : t(`标记「${w.title}」为已实现`, `Mark “${w.title}” as achieved`);
  const stars = [1, 2, 3, 4, 5]
    .map((i) => `<span class="star${i <= w.stars ? " on" : ""}" aria-hidden="true">★</span>`)
    .join("");
  const meta: string[] = [];
  meta.push(`<span class="cat-tag">${esc(categoryLabel(w.category, lang))}</span>`);
  if (done) {
    const label = w.doneAt ? (dateText.get(w.doneAt) ?? w.doneAt) : "";
    meta.push(
      `<span class="state-done">${esc(t("已实现", "Achieved"))}${label ? ` · ${esc(label)}` : ""}</span>`,
    );
  } else if (dropped) {
    meta.push(`<span class="state-dropped">${esc(t("已放弃", "Let go"))}</span>`);
  }
  const progressHtml = `
    <span class="wish-progress-box">
      <nt-progress class="wish-progress" value="${w.progress}" max="100" aria-label="${esc(t("进度", "Progress"))}"></nt-progress>
      <span class="wish-progress-text">${esc(
        w.numeric && w.target > 0
          ? t(`累计 ${fmtNum(w.current)} / 目标 ${fmtNum(w.target)} · ${w.progress}%`, `${fmtNum(w.current)} / ${fmtNum(w.target)} · ${w.progress}%`)
          : t(`进度 ${w.progress}%`, `Progress ${w.progress}%`),
      )}</span>
    </span>`;
  const noteHtml = w.note.trim()
    ? `<span class="wish-note">${esc(clip(w.note.trim(), 140))}</span>`
    : "";
  const editLabel = t(`编辑「${w.title}」`, `Edit “${w.title}”`);
  return `<div class="card wish-card ${w.status}">
    <div class="wish-row">
      <button class="check${done ? " on" : ""}" type="button" data-act="toggle" data-id="${esc(w.id)}" aria-label="${esc(checkLabel)}" aria-pressed="${done}">
        <span class="check-ring"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12.6l4.2 4.2 8.8-9.2"/></svg></span>
      </button>
      <div class="wish-body" role="button" tabindex="0" data-act="edit" data-id="${esc(w.id)}" aria-label="${esc(editLabel)}">
        <span class="wish-top">
          <span class="wish-title">${esc(w.title)}</span>
          <span class="stars" role="img" aria-label="${esc(t(`心愿值 ${w.stars} 星`, `Desire ${w.stars} of 5`))}">${stars}</span>
        </span>
        <span class="wish-meta">${meta.join("")}</span>
        ${progressHtml}
        ${noteHtml}
      </div>
    </div>
  </div>`;
}

async function renderList(): Promise<void> {
  const seq = ++listSeq;
  if (loading) {
    listEl.innerHTML = `<div class="card list-message">${esc(t("正在读取愿望…", "Loading wishes…"))}</div>`;
    return;
  }
  if (loadError) {
    listEl.innerHTML = `<div class="card empty-wrap"><nt-empty icon="list">${esc(t("读取愿望失败", "Couldn't load wishes"))}<br>${esc(loadError)}</nt-empty></div>
      <div class="center"><button id="retry-btn" class="secondary-btn" type="button">${esc(t("重试", "Retry"))}</button></div>`;
    return;
  }
  if (wishes.length === 0) {
    listEl.innerHTML = `<div class="card empty-wrap"><nt-empty icon="list">${esc(t("还没有愿望", "No wishes yet"))}<br>${esc(t("点「新愿望」，把想做的事记下来", "Tap “New wish” to note what you want to do"))}</nt-empty>
      <div class="center"><button id="empty-add-btn" class="empty-add" type="button">＋ ${esc(t("写下第一个愿望", "Write your first wish"))}</button></div></div>`;
    return;
  }
  const items = visibleWishes(wishes, ui, query);
  if (items.length === 0) {
    listEl.innerHTML = `<div class="card empty-wrap"><nt-empty icon="list">${esc(t("没有符合条件的愿望", "No wishes match"))}<br>${esc(t("换个筛选，或清空搜索", "Try another filter or clear the search"))}</nt-empty>
      <div class="center"><button id="clear-filter-btn" class="secondary-btn" type="button">${esc(t("清空筛选", "Clear filters"))}</button></div></div>${listAddHtml()}`;
    return;
  }
  const days = new Set<string>();
  for (const w of items) {
    if (w.status === "done" && w.doneAt) days.add(w.doneAt);
  }
  await Promise.all([...days].map((day) => dayText(day)));
  if (seq !== listSeq) return;
  listEl.innerHTML = items.map(wishCardHtml).join("") + listAddHtml();
}

/* ───────────────────────── 表单 ───────────────────────── */

function starHint(stars: number): string {
  const zhHints: Record<number, string> = {
    1: "随缘实现",
    2: "有点想要",
    3: "想要",
    4: "很想要",
    5: "一定要实现",
  };
  const enHints: Record<number, string> = {
    1: "Maybe someday",
    2: "A little tempted",
    3: "Want it",
    4: "Really want it",
    5: "Must make it happen",
  };
  return (zh() ? zhHints : enHints)[stars] ?? "";
}

function formError(message: string): void {
  const box = formView.querySelector<HTMLElement>("#form-error");
  if (!box) {
    if (message) void toast(message);
    return;
  }
  box.textContent = message;
  box.hidden = !message;
}

function renderForm(): void {
  const editing = editingId ? (wishes.find((w) => w.id === editingId) ?? null) : null;
  const w = editing;
  formStars = w ? w.stars : 3;
  const categories = availableCategories(config.categories, w ? [w.category] : [], lang);
  const category = w && categories.some((c) => c.value === w.category) ? w.category : categories[0]!.value;
  const doneDate = w?.status === "done" && w.doneAt ? (dateText.get(w.doneAt) ?? w.doneAt) : "";
  const initialProgress = w ? w.progress : 0;
  const initialNumeric = w?.numeric === true && (w?.target ?? 0) > 0;
  const initialTarget = initialNumeric ? fmtNum(w!.target) : "";
  const initialCurrent = initialNumeric ? fmtNum(w!.current) : "";
  const initialChange = initialNumeric ? "0" : "";
  const initialBarPct = initialNumeric ? progressFromNumbers(w!.current, w!.target) : initialProgress;
  formView.innerHTML = `
    ${
      doneDate
        ? `<div class="form-state">${esc(t("这个愿望已实现", "This wish is achieved"))} · ${esc(doneDate)}</div>`
        : ""
    }
    <div class="card form-card">
      <label class="field">
        <span class="field-label">${esc(t("愿望", "Wish"))} <span class="req" aria-hidden="true">*</span></span>
        <input id="f-title" class="text-input" type="text" maxlength="${MAX_TITLE}" autocomplete="off" value="${esc(w?.title ?? "")}" placeholder="${esc(t("想买什么、想去哪里、想学什么…", "What to buy, where to go, what to learn…"))}">
      </label>
      <div class="field">
        <span class="field-label">${esc(t("分类", "Category"))}</span>
        <nt-select id="f-category" class="field-select" aria-label="${esc(t("分类", "Category"))}">
          ${categories.map((c) => `<option value="${esc(c.value)}">${esc(c.label)}</option>`).join("")}
        </nt-select>
      </div>
      <div class="field">
        <span class="field-label">${esc(t("心愿值", "Desire"))}</span>
        <div class="star-picker" id="star-picker" role="group" aria-label="${esc(t("心愿值", "Desire"))}">
          ${[1, 2, 3, 4, 5]
            .map(
              (i) =>
                `<button type="button" class="star-btn${i <= formStars ? " on" : ""}" data-star="${i}" aria-label="${esc(t(`${i} 星`, `${i} of 5 stars`))}" aria-pressed="${i === formStars}">★</button>`,
            )
            .join("")}
        </div>
        <span class="field-hint" id="star-hint">${esc(starHint(formStars))}</span>
      </div>
      <div class="field">
        <div class="progress-head">
          <span class="field-label">${esc(t("进度", "Progress"))}</span>
          <label class="numeric-toggle">
            <input id="f-numeric" class="numeric-check" type="checkbox"${initialNumeric ? " checked" : ""}>
            <span>${esc(t("数值型", "Numeric"))}</span>
          </label>
        </div>
        <div class="progress-bar-row">
          <input id="f-progress-slider" class="progress-slider" type="range" min="0" max="${MAX_PROGRESS}" step="${PROGRESS_STEP}" value="${initialBarPct}" style="--pct:${initialBarPct}%" aria-label="${esc(t("进度", "Progress"))}"${initialNumeric ? " disabled" : ""}>
          <span class="progress-unit" id="f-progress-text">${initialBarPct}%</span>
        </div>
        <div id="f-numeric-fields" class="numeric-fields"${initialNumeric ? "" : " hidden"}>
          <label class="num-field">
            <span>${esc(t("目标值", "Target"))}</span>
            <input id="f-target" type="number" inputmode="decimal" step="any" min="0" value="${esc(initialTarget)}" placeholder="0">
          </label>
          <label class="num-field">
            <span>${esc(t("累计值", "Current"))}</span>
            <input id="f-current" type="number" inputmode="decimal" step="any" min="0" value="${esc(initialCurrent)}" placeholder="0">
          </label>
          <label class="num-field">
            <span>${esc(t("变动值", "Change"))}</span>
            <input id="f-change" type="number" inputmode="decimal" step="any" value="${esc(initialChange)}" placeholder="±">
          </label>
        </div>
        <span class="field-hint" id="f-progress-hint">${esc(
          initialNumeric
            ? t("进度按 累计值 ÷ 目标值 自动计算；变动值会加到累计值上，可为负。", "Progress is current ÷ target; change is added to current and may be negative.")
            : t("拖动进度条设置进度；勾选右上角「数值型」可按目标值、累计值计算。", "Drag to set progress, or tick Numeric to use target, current and change."),
        )}</span>
      </div>
      <label class="field">
        <span class="field-label">${esc(t("备注", "Note"))}</span>
        <textarea id="f-note" class="text-area" rows="3" maxlength="${MAX_NOTE}" placeholder="${esc(t("为什么想要它、打算什么时候实现…", "Why you want it, when you plan to make it happen…"))}">${esc(w?.note ?? "")}</textarea>
      </label>
      <p id="form-error" class="form-error" role="alert" hidden></p>
      <div class="form-actions">
        <button id="form-save" class="primary-btn" type="button">${esc(t("保存", "Save"))}</button>
      </div>
    </div>
    ${
      w
        ? `<div class="card status-card">
            <div class="status-actions">
              ${
                w.status === "active"
                  ? `<button class="status-btn" type="button" data-action="done">${esc(t("标记已实现", "Mark as achieved"))}</button>`
                  : ""
              }
              ${
                w.status === "done"
                  ? `<button class="status-btn" type="button" data-action="active">${esc(t("恢复为愿望中", "Restore to wishing"))}</button>`
                  : ""
              }
              ${
                w.status === "active" || w.status === "done"
                  ? `<button class="status-btn" type="button" data-action="drop">${esc(t("放弃愿望", "Let go"))}</button>`
                  : ""
              }
              ${
                w.status === "dropped"
                  ? `<button class="status-btn" type="button" data-action="active">${esc(t("恢复为愿望中", "Restore to wishing"))}</button>`
                  : ""
              }
              <button class="status-btn danger" type="button" data-action="delete">${esc(t("删除愿望", "Delete wish"))}</button>
            </div>
          </div>`
        : ""
    }`;
  const select = formView.querySelector<NtSelect>("#f-category");
  if (select) select.value = category;
  bindProgressControls();
}

function readNumInput(selector: string): number | null {
  const el = formView.querySelector<HTMLInputElement>(selector);
  if (!el) return null;
  const text = el.value.trim();
  if (!text) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/** 表单里数值型与进度条的联动：数值型按累计值+变动值÷目标值计算，非数值型直接拖进度条。 */
function bindProgressControls(): void {
  const numericEl = formView.querySelector<HTMLInputElement>("#f-numeric");
  const slider = formView.querySelector<HTMLInputElement>("#f-progress-slider");
  const fields = formView.querySelector<HTMLElement>("#f-numeric-fields");
  const textEl = formView.querySelector<HTMLElement>("#f-progress-text");
  const hintEl = formView.querySelector<HTMLElement>("#f-progress-hint");
  if (!numericEl || !slider || !fields || !textEl || !hintEl) return;

  const paintSlider = (pct: number): void => {
    slider.style.setProperty("--pct", `${pct}%`);
    textEl.textContent = `${pct}%`;
  };

  const syncFromNumbers = (): void => {
    const target = readNumInput("#f-target") ?? 0;
    const current = readNumInput("#f-current") ?? 0;
    const change = readNumInput("#f-change") ?? 0;
    const effective = Math.max(0, current + change);
    const pct = target > 0 ? progressFromNumbers(effective, target) : 0;
    slider.value = String(pct);
    paintSlider(pct);
  };

  const syncMode = (): void => {
    const numeric = numericEl.checked;
    fields.hidden = !numeric;
    slider.disabled = numeric;
    hintEl.textContent = numeric
      ? t("进度按 累计值 ÷ 目标值 自动计算；变动值会加到累计值上，可为负。", "Progress is current ÷ target; change is added to current and may be negative.")
      : t("拖动进度条设置进度；勾选右上角「数值型」可按目标值、累计值计算。", "Drag to set progress, or tick Numeric to use target, current and change.");
    if (numeric) syncFromNumbers();
    else paintSlider(clampProgress(Number(slider.value)));
  };

  slider.addEventListener("input", () => {
    if (numericEl.checked) return;
    paintSlider(clampProgress(Number(slider.value)));
  });
  numericEl.addEventListener("change", syncMode);
  for (const id of ["#f-target", "#f-current", "#f-change"]) {
    formView.querySelector<HTMLInputElement>(id)?.addEventListener("input", () => {
      if (numericEl.checked) syncFromNumbers();
    });
  }
}

async function openForm(id: string | null): Promise<void> {
  if (id) {
    const w = wishes.find((item) => item.id === id);
    if (!w) return;
    if (w.status === "done" && w.doneAt) await dayText(w.doneAt);
    editingId = id;
  } else {
    editingId = null;
  }
  view = "form";
  listView.hidden = true;
  formView.hidden = false;
  const title = editingId ? t("编辑愿望", "Edit wish") : t("新愿望", "New wish");
  try {
    backDrop = nt.ui.onBack(() => closeForm(true), { title });
  } catch {
    backDrop = null;
  }
  renderForm();
  try {
    window.scrollTo(0, 0);
  } catch {
    // 滚动失败不影响表单。
  }
}

function closeForm(fromHost: boolean): void {
  if (!fromHost) {
    const drop = backDrop;
    backDrop = null;
    try {
      drop?.();
    } catch {
      // 层可能已被宿主收起。
    }
  } else {
    backDrop = null;
  }
  editingId = null;
  view = "list";
  formView.hidden = true;
  listView.hidden = false;
  renderHero();
  renderToolbar();
  void renderList();
  try {
    window.scrollTo(0, 0);
  } catch {
    // 忽略。
  }
}

async function submitForm(): Promise<void> {
  if (formBusy) return;
  const titleEl = formView.querySelector<HTMLInputElement>("#f-title");
  const noteEl = formView.querySelector<HTMLTextAreaElement>("#f-note");
  const selectEl = formView.querySelector<NtSelect>("#f-category");
  const sliderEl = formView.querySelector<HTMLInputElement>("#f-progress-slider");
  const numericEl = formView.querySelector<HTMLInputElement>("#f-numeric");
  const saveBtn = formView.querySelector<HTMLButtonElement>("#form-save");
  if (!titleEl || !noteEl || !selectEl || !sliderEl || !saveBtn) return;

  formError("");
  const title = titleEl.value.trim();
  if (!title) {
    formError(t("请填写愿望名称", "Enter a wish name"));
    titleEl.focus();
    return;
  }
  const note = noteEl.value.trim().slice(0, MAX_NOTE);
  const fallbackCategory = availableCategories(config.categories, [], lang)[0]?.value ?? "other";
  const rawCategory = typeof selectEl.value === "string" ? selectEl.value.trim().slice(0, MAX_CATEGORY_LEN) : "";
  const category = rawCategory || fallbackCategory;
  const numeric = Boolean(numericEl?.checked);
  let progress: number;
  let target = 0;
  let current = 0;
  if (numeric) {
    const targetVal = readNumInput("#f-target");
    if (targetVal === null || targetVal <= 0) {
      formError(t("数值型进度需要填写大于 0 的目标值", "Numeric progress needs a target greater than 0"));
      formView.querySelector<HTMLInputElement>("#f-target")?.focus();
      return;
    }
    const currentVal = readNumInput("#f-current") ?? 0;
    const changeVal = readNumInput("#f-change") ?? 0;
    if (currentVal < 0) {
      formError(t("累计值不能小于 0", "Current value can't be below 0"));
      formView.querySelector<HTMLInputElement>("#f-current")?.focus();
      return;
    }
    const effective = currentVal + changeVal;
    if (effective < 0) {
      formError(t("累计值加上变动值后不能小于 0", "Current value plus change can't be below 0"));
      formView.querySelector<HTMLInputElement>("#f-change")?.focus();
      return;
    }
    target = roundNumber(targetVal);
    current = roundNumber(effective);
    progress = progressFromNumbers(current, target);
  } else {
    const rawProgress = Number(sliderEl.value);
    progress = clampProgress(Number.isFinite(rawProgress) ? rawProgress : 0);
  }
  const owned = editingId !== null;
  const existing = owned ? (wishes.find((w) => w.id === editingId) ?? null) : null;
  if (owned && !existing) {
    formError(t("这个愿望已被删除", "This wish was deleted elsewhere"));
    return;
  }
  const now = Date.now();
  const next: Wish = existing
    ? {
        ...existing,
        title,
        note,
        category,
        stars: formStars,
        progress,
        numeric,
        target,
        current,
        updatedAt: now,
      }
    : {
        v: 1,
        id: nt.id(),
        title,
        note,
        category,
        stars: formStars,
        progress,
        numeric,
        target,
        current,
        status: "active",
        createdAt: now,
        updatedAt: now,
        doneAt: null,
      };
  formBusy = true;
  saveBtn.disabled = true;
  saveBtn.textContent = t("保存中…", "Saving…");
  const ok = await writeWish(next);
  formBusy = false;
  saveBtn.disabled = false;
  saveBtn.textContent = t("保存", "Save");
  if (!ok) return;
  if (!existing) {
    query = "";
    searchInput.value = "";
    ui = { ...ui, status: "all", category: "all" };
    persistUi();
  }
  closeForm(false);
  void toast(existing ? t("已保存", "Saved") : t("愿望已添加", "Wish added"));
}

/* ───────────────────────── 操作 ───────────────────────── */

/** 恢复为愿望中时的进度：数值型按累计值/目标值重算，其余沿用原进度。 */
function activeProgress(w: Wish): number {
  if (w.numeric && w.target > 0) return progressFromNumbers(w.current, w.target);
  return w.progress;
}

async function toggleDone(id: string): Promise<void> {
  if (pendingIds.has(id)) return;
  const w = wishes.find((item) => item.id === id);
  if (!w) return;
  pendingIds.add(id);
  const nextStatus: WishStatus = w.status === "done" ? "active" : "done";
  const next: Wish = {
    ...w,
    status: nextStatus,
    progress: nextStatus === "done" ? MAX_PROGRESS : activeProgress(w),
    current: nextStatus === "done" && w.numeric ? Math.max(w.current, w.target) : w.current,
    doneAt: nextStatus === "done" ? todayStr() : null,
    updatedAt: Date.now(),
  };
  const ok = await writeWish(next);
  pendingIds.delete(id);
  if (!ok) return;
  renderHero();
  await renderList();
  if (nextStatus === "done") playDoneSound();
}

async function setStatusFromForm(status: WishStatus): Promise<void> {
  if (!editingId) return;
  const w = wishes.find((item) => item.id === editingId);
  if (!w) return;
  if (status === "dropped") {
    let yes = false;
    try {
      yes = await nt.ui.confirm(
        t(`把「${w.title}」标记为放弃？之后可以随时恢复。`, `Let go of “${w.title}”? You can restore it anytime.`),
      );
    } catch {
      yes = false;
    }
    if (!yes) return;
  }
  const next: Wish = {
    ...w,
    status,
    progress: status === "done" ? MAX_PROGRESS : activeProgress(w),
    current: status === "done" && w.numeric ? Math.max(w.current, w.target) : w.current,
    doneAt: status === "done" ? todayStr() : null,
    updatedAt: Date.now(),
  };
  const ok = await writeWish(next);
  if (!ok) return;
  closeForm(false);
  if (status === "done") {
    playDoneSound();
    void toast(t("已实现 🎉", "Achieved 🎉"));
  } else if (status === "dropped") {
    void toast(t("已放弃", "Let go"));
  }
}

async function deleteFromForm(): Promise<void> {
  if (!editingId) return;
  const w = wishes.find((item) => item.id === editingId);
  if (!w) return;
  let yes = false;
  try {
    yes = await nt.ui.confirm(t(`删除「${w.title}」？删除后无法恢复。`, `Delete “${w.title}”? This can't be undone.`));
  } catch {
    yes = false;
  }
  if (!yes) return;
  try {
    await deleteWish(w.id);
    wishes = wishes.filter((item) => item.id !== w.id);
    scheduleDecorations();
    closeForm(false);
    void toast(t("已删除", "Deleted"));
  } catch (error) {
    await toast(errorText(error));
  }
}

/* ───────────────────────── 事件 ───────────────────────── */

searchInput.addEventListener("input", () => {
  query = searchInput.value;
  void renderList();
});

sortSelect.addEventListener("change", () => {
  const value = sortSelect.value;
  if (value === ui.sort) return;
  ui = {
    ...ui,
    sort: (["recent", "stars", "progress"] as readonly string[]).includes(value) ? (value as SortKey) : "recent",
  };
  persistUi();
  void renderList();
});

statusChips.addEventListener("click", (event) => {
  const chipEl = (event.target as Element).closest<HTMLElement>("[data-status]");
  const value = chipEl?.dataset.status;
  if (!value || !(["all", ...STATUS_IDS] as readonly string[]).includes(value)) return;
  if (ui.status === value) return;
  ui = { ...ui, status: value as StatusFilter };
  persistUi();
  renderChips();
  void renderList();
});

categoryChips.addEventListener("click", (event) => {
  const chipEl = (event.target as Element).closest<HTMLElement>("[data-category]");
  const value = chipEl?.dataset.category;
  if (!value) return;
  if (ui.category === value) return;
  ui = { ...ui, category: value };
  persistUi();
  renderChips();
  void renderList();
});

listEl.addEventListener("click", (event) => {
  const target = event.target as Element;
  const actionEl = target.closest<HTMLElement>("[data-act]");
  if (actionEl) {
    const id = actionEl.dataset.id ?? "";
    const act = actionEl.dataset.act;
    if (act === "toggle") void toggleDone(id);
    else if (act === "edit") void openForm(id);
    return;
  }
  if (target.closest("#retry-btn")) {
    void reload(true);
    return;
  }
  if (target.closest("#empty-add-btn") || target.closest("#list-add-btn")) {
    void openForm(null);
    return;
  }
  if (target.closest("#clear-filter-btn")) {
    query = "";
    searchInput.value = "";
    ui = { ...ui, status: "all", category: "all" };
    persistUi();
    renderChips();
    void renderList();
  }
});

listEl.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const target = event.target as Element;
  const editEl = target.closest<HTMLElement>('[data-act="edit"]');
  if (!editEl || target !== editEl) return;
  event.preventDefault();
  void openForm(editEl.dataset.id ?? "");
});

formView.addEventListener("click", (event) => {
  const target = event.target as Element;
  const star = target.closest<HTMLElement>(".star-btn");
  if (star) {
    const value = Number(star.dataset.star);
    if (!Number.isInteger(value) || value < 1 || value > 5) return;
    formStars = value;
    for (const btn of formView.querySelectorAll<HTMLElement>(".star-btn")) {
      const on = Number(btn.dataset.star) <= value;
      btn.classList.toggle("on", on);
      if (Number(btn.dataset.star) === value) {
        btn.setAttribute("aria-pressed", "true");
      } else {
        btn.setAttribute("aria-pressed", "false");
      }
    }
    const hint = formView.querySelector<HTMLElement>("#star-hint");
    if (hint) hint.textContent = starHint(value);
    return;
  }
  if (target.closest("#form-save")) {
    void submitForm();
    return;
  }
  const statusBtn = target.closest<HTMLElement>("[data-action]");
  if (statusBtn) {
    const action = statusBtn.dataset.action;
    if (action === "done") void setStatusFromForm("done");
    else if (action === "active") void setStatusFromForm("active");
    else if (action === "drop") void setStatusFromForm("dropped");
    else if (action === "delete") void deleteFromForm();
  }
});

formView.addEventListener("input", (event) => {
  const target = event.target as HTMLElement | null;
  if (!target) return;
  const box = formView.querySelector<HTMLElement>("#form-error");
  if (box && !box.hidden) box.hidden = true;
});

formView.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.isComposing) return;
  const target = event.target as HTMLElement | null;
  if (!target) return;
  if (target.id === "f-title") {
    event.preventDefault();
    void submitForm();
  } else if (target.id === "f-note" && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    void submitForm();
  }
});

/* ───────────────────────── 读取与启动 ───────────────────────── */

async function reload(initial = false): Promise<void> {
  const seq = ++loadSeq;
  if (initial) {
    loading = true;
    loadError = null;
    void renderList();
  }
  try {
    const all = await loadAll();
    if (seq !== loadSeq) return;
    wishes = all.wishes;
    config = all.config;
    loading = false;
    loadError = null;
    if (view === "list") {
      renderHero();
      renderToolbar();
      await renderList();
    }
    if (initial) scheduleDecorations();
  } catch (error) {
    if (seq !== loadSeq) return;
    loading = false;
    loadError = errorText(error);
    if (view === "list") {
      renderHero();
      void renderList();
    }
  }
}

async function boot(): Promise<void> {
  renderHero();
  renderToolbar();
  void renderList();
  try {
    ui = await loadUi();
  } catch {
    ui = { ...DEFAULT_UI };
  }
  await reload(true);
}

nt.on("data", () => {
  void reload(false);
});

nt.on("context", () => {
  const nextLang = langNow();
  if (nextLang === lang) return;
  lang = nextLang;
  datePromises.clear();
  dateText.clear();
  if (view === "list") {
    renderHero();
    renderToolbar();
    void renderList();
  }
});

void boot();