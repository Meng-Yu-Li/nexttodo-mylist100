import "./style.css";
import {
  DEFAULT_CATEGORIES,
  DEFAULT_CONFIG,
  MAX_CATEGORIES,
  MAX_CATEGORY_LEN,
  categoryLabel,
  escapeHtml as esc,
  normalizeCategories,
  type Lang,
  type WishConfig,
} from "./model";
import { errorCode, langNow, loadConfig, refreshDecorations, saveConfig } from "./store";

type NtSwitch = HTMLElement & { checked: boolean };

const app = document.querySelector<HTMLElement>("#app")!;

let lang: Lang = langNow();
let rawCards = DEFAULT_CONFIG.cards;
let rawCategories: string[] = [...DEFAULT_CATEGORIES];
let dirty = false;
let saving = false;

const zh = (): boolean => lang === "zh";
const t = (zhText: string, enText: string): string => (zh() ? zhText : enText);

function errorMessage(error: unknown): string {
  const code = errorCode(error);
  if (code === "too_fast") return t("操作太快了，请稍等片刻再试", "Too many writes at once. Try again in a moment.");
  if (code === "forbidden") return t("没有权限执行这个操作", "You don't have permission to do that.");
  return t("保存失败，请稍后再试", "Couldn't save. Try again.");
}

function setStatus(text: string): void {
  const el = app.querySelector<HTMLElement>("#settings-status");
  if (el) el.textContent = text;
}

function markDirty(): void {
  dirty = true;
  setStatus(t("有尚未保存的更改", "Unsaved changes"));
}

function renderCategoryList(): void {
  const listEl = app.querySelector<HTMLElement>("#cat-list");
  if (!listEl) return;
  listEl.innerHTML = rawCategories
    .map((cat, index) => {
      const label = categoryLabel(cat, lang);
      return `<div class="cat-row">
        <span class="cat-name">${esc(label)}</span>
        <button class="cat-remove" type="button" data-index="${index}" aria-label="${esc(t(`删除分类「${label}」`, `Remove category “${label}”`))}">${esc(t("删除", "Remove"))}</button>
      </div>`;
    })
    .join("");
}

function applyInputs(): void {
  const switchEl = app.querySelector<NtSwitch>("#cards-enabled");
  if (switchEl) switchEl.checked = rawCards;
  const inputEl = app.querySelector<HTMLInputElement>("#cat-input");
  if (inputEl) inputEl.value = "";
  renderCategoryList();
}

function render(): void {
  app.innerHTML = `
  <div class="settings-page">
    <div class="card settings-card">
      <p class="settings-help">${esc(t("这些设置会跟随你的账号同步到所有设备。", "These settings sync with your account across all your devices."))}</p>
      <div class="settings-list">
        <div class="settings-widget">
          <div>
            <strong>${esc(t("启用愿望卡片", "Enable wish card"))}</strong>
            <small>${esc(t("在支持插件卡片的桌面小组件和菜单栏小窗里显示愿望进度，默认关闭。", "Shows wish progress in widgets and the menu bar panel that support plugin cards. Off by default."))}</small>
          </div>
          <nt-switch id="cards-enabled" aria-label="${esc(t("启用愿望卡片", "Enable wish card"))}"></nt-switch>
        </div>
        <p class="settings-note">${esc(t("卡片会随账号同步，其他能读取卡片的插件也能看到卡片上的愿望标题。", "The card syncs with your account, and other plugins that can read cards can see the wish titles on it."))}</p>
      </div>

      <div class="settings-section">
        <h2 class="settings-section-title">${esc(t("愿望分类", "Wish categories"))}</h2>
        <p class="settings-section-help">${esc(t("默认有想买、想去、想学，可以自行添加或删除；改完点保存生效。", "Defaults are To buy, To visit and To learn. Add or remove your own; changes apply after you tap Save."))}</p>
        <div id="cat-list" class="cat-list"></div>
        <div class="cat-add">
          <input id="cat-input" class="text-input cat-input" type="text" maxlength="${MAX_CATEGORY_LEN}" autocomplete="off" enterkeyhint="done" placeholder="${esc(t("新分类名称，最多 12 字", "New category, up to 12 characters"))}" aria-label="${esc(t("新分类名称", "New category name"))}">
          <button id="cat-add-btn" class="secondary-btn cat-add-btn" type="button">${esc(t("添加", "Add"))}</button>
        </div>
        <p class="settings-note">${esc(t("删除分类不会改动已有愿望的分类；最多保留 12 个分类。", "Removing a category doesn't change existing wishes; up to 12 categories."))}</p>
      </div>

      <div class="settings-actions">
        <button id="save-settings" class="primary-btn" type="button">${esc(t("保存", "Save"))}</button>
        <button id="reset-settings" class="secondary-btn" type="button">${esc(t("恢复默认", "Restore defaults"))}</button>
      </div>
      <p id="settings-status" class="settings-status" role="status" aria-live="polite"></p>
    </div>
  </div>`;
  applyInputs();
  bind();
  setStatus(dirty ? t("有尚未保存的更改", "Unsaved changes") : "");
}

function addCategory(): void {
  const inputEl = app.querySelector<HTMLInputElement>("#cat-input");
  if (!inputEl) return;
  const value = inputEl.value.trim().slice(0, MAX_CATEGORY_LEN);
  if (!value) {
    setStatus(t("请输入分类名称", "Enter a category name"));
    inputEl.focus();
    return;
  }
  if (rawCategories.length >= MAX_CATEGORIES) {
    setStatus(t(`最多只能添加 ${MAX_CATEGORIES} 个分类`, `You can have up to ${MAX_CATEGORIES} categories`));
    return;
  }
  const lower = value.toLowerCase();
  const duplicate = rawCategories.some(
    (cat) => cat.toLowerCase() === lower || categoryLabel(cat, lang).toLowerCase() === lower,
  );
  if (duplicate) {
    setStatus(t("已经有这个分类了", "That category already exists"));
    return;
  }
  rawCategories = [...rawCategories, value];
  inputEl.value = "";
  renderCategoryList();
  markDirty();
  inputEl.focus();
}

function bind(): void {
  const switchEl = app.querySelector<NtSwitch>("#cards-enabled");
  const saveBtn = app.querySelector<HTMLButtonElement>("#save-settings");
  const resetBtn = app.querySelector<HTMLButtonElement>("#reset-settings");
  const addBtn = app.querySelector<HTMLButtonElement>("#cat-add-btn");
  const inputEl = app.querySelector<HTMLInputElement>("#cat-input");
  const listEl = app.querySelector<HTMLElement>("#cat-list");
  switchEl?.addEventListener("change", markDirty);
  saveBtn?.addEventListener("click", () => void saveSettings());
  addBtn?.addEventListener("click", addCategory);
  inputEl?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    addCategory();
  });
  listEl?.addEventListener("click", (event) => {
    const btn = (event.target as Element).closest<HTMLElement>(".cat-remove");
    if (!btn) return;
    const index = Number(btn.dataset.index);
    if (!Number.isInteger(index) || index < 0 || index >= rawCategories.length) return;
    if (rawCategories.length <= 1) {
      setStatus(t("至少保留一个分类", "Keep at least one category"));
      return;
    }
    rawCategories = rawCategories.filter((_, i) => i !== index);
    renderCategoryList();
    markDirty();
  });
  resetBtn?.addEventListener("click", () => {
    rawCards = DEFAULT_CONFIG.cards;
    rawCategories = [...DEFAULT_CATEGORIES];
    applyInputs();
    markDirty();
    setStatus(t("点击保存以恢复默认", "Tap Save to restore defaults"));
  });
}

async function saveSettings(): Promise<void> {
  if (saving) return;
  const switchEl = app.querySelector<NtSwitch>("#cards-enabled");
  const saveBtn = app.querySelector<HTMLButtonElement>("#save-settings");
  if (!switchEl || !saveBtn) return;
  const next: WishConfig = {
    v: 2,
    cards: Boolean(switchEl.checked ?? switchEl.hasAttribute("checked")),
    categories: normalizeCategories(rawCategories),
  };
  saving = true;
  saveBtn.disabled = true;
  setStatus(t("正在保存…", "Saving…"));
  try {
    await saveConfig(next);
    rawCards = next.cards;
    rawCategories = [...next.categories];
    applyInputs();
    dirty = false;
    setStatus(t("已保存", "Saved"));
    // 对齐侧栏和卡片：开启后立即发布，关闭后撤下。
    void refreshDecorations();
  } catch (error) {
    setStatus(errorMessage(error));
  } finally {
    saving = false;
    saveBtn.disabled = false;
  }
}

async function boot(): Promise<void> {
  const emptyState = `
  <div class="settings-page">
    <div class="card settings-card">
      <p class="settings-status">${esc(t("正在读取设置…", "Loading settings…"))}</p>
    </div>
  </div>`;
  app.innerHTML = emptyState;
  try {
    const config = await loadConfig();
    rawCards = config.cards;
    rawCategories = [...config.categories];
  } catch (error) {
    app.innerHTML = `
    <div class="settings-page">
      <div class="card settings-card">
        <p class="settings-status" role="alert">${esc(errorMessage(error))}</p>
        <div class="settings-actions"><button id="settings-retry" class="primary-btn" type="button">${esc(t("重试", "Retry"))}</button></div>
      </div>
    </div>`;
    app.querySelector("#settings-retry")?.addEventListener("click", () => void boot());
    return;
  }
  dirty = false;
  render();
}

nt.on("data", () => {
  if (dirty || saving) return;
  void loadConfig()
    .then((next) => {
      if (dirty || saving) return;
      const sameCats =
        next.categories.length === rawCategories.length &&
        next.categories.every((cat, i) => cat === rawCategories[i]);
      if (next.cards === rawCards && sameCats) return;
      rawCards = next.cards;
      rawCategories = [...next.categories];
      render();
    })
    .catch(() => {});
});

nt.on("context", () => {
  const next = langNow();
  if (next === lang) return;
  lang = next;
  render();
});

void boot();