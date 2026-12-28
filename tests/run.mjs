// 愿望清单纯逻辑测试：node tests/run.mjs（Node 22 原生加载 .ts）。
import assert from "node:assert/strict";
import {
  MAX_CATEGORIES,
  MAX_CATEGORY_LEN,
  MAX_NOTE,
  MAX_PROGRESS,
  MAX_TITLE,
  availableCategories,
  buildWishCard,
  categoryLabel,
  clampProgress,
  clip,
  escapeHtml,
  normalizeCategories,
  normalizeConfig,
  normalizeUi,
  normalizeWish,
  progressFromNumbers,
  progressOf,
  roundNumber,
  sidebarOf,
  statsOf,
  visibleWishes,
} from "../src/model.ts";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

const base = (patch = {}) => ({
  v: 1,
  id: "w1",
  title: "买一台相机",
  note: "",
  category: "buy",
  stars: 3,
  progress: 0,
  status: "active",
  createdAt: 1000,
  updatedAt: 1000,
  doneAt: null,
  ...patch,
});

test("normalizeWish 清洗字段并夹紧范围", () => {
  const w = normalizeWish(
    {
      title: "  学吉他  ",
      category: "   ",
      stars: 9,
      progress: 140,
      status: "weird",
      note: "x".repeat(700),
      target: 100,
      link: "https://example.com",
    },
    "wish:abc",
  );
  assert.equal(w.id, "wish:abc");
  assert.equal(w.title, "学吉他");
  assert.equal(w.category, "other");
  assert.equal(w.stars, 5);
  assert.equal(w.progress, MAX_PROGRESS);
  assert.equal(w.status, "active");
  assert.equal(w.note.length, MAX_NOTE);
  assert.equal(w.target, 0);
  assert.equal(w.current, 0);
  assert.equal(w.numeric, false);
  assert.equal("link" in w, false);
  assert.equal(normalizeWish({ title: "   " }, "x"), null);
  assert.equal(normalizeWish(null, "x"), null);
  assert.equal(normalizeWish({ title: "y".repeat(200), progress: -10 }, "x").progress, 0);
  assert.equal(normalizeWish({ title: "y".repeat(200) }, "x").title.length, MAX_TITLE);
  assert.equal(normalizeWish({ title: "去旅行", category: "  旅行  " }, "w2").category, "旅行");
  assert.equal(normalizeWish({ title: "长分类", category: "一".repeat(30) }, "w3").category.length, MAX_CATEGORY_LEN);
});

test("normalizeWish 兼容旧版金额/已攒数据折算进度", () => {
  const fromMoney = normalizeWish(
    { title: "买相机", target: 4000, saved: 1000, status: "active", createdAt: 1 },
    "w1",
  );
  assert.equal(fromMoney.progress, 25);
  const doneNoMoney = normalizeWish({ title: "看日出", status: "done", createdAt: 1 }, "w1");
  assert.equal(doneNoMoney.progress, 100);
  const activeNoMoney = normalizeWish({ title: "看日出", status: "active", createdAt: 1 }, "w1");
  assert.equal(activeNoMoney.progress, 0);
  assert.equal(normalizeWish({ title: "旧数据", target: 0, saved: 99 }, "w1").progress, 0);
});

test("normalizeWish 已实现时补日期，非已实现清空日期", () => {
  const done = normalizeWish(
    { title: "去云南", status: "done", doneAt: "2026-05-01", updatedAt: Date.UTC(2026, 4, 2) },
    "w1",
  );
  assert.equal(done.status, "done");
  assert.equal(done.doneAt, "2026-05-01");
  const fallback = normalizeWish({ title: "去云南", status: "done", updatedAt: 5000 }, "w1");
  assert.match(fallback.doneAt, /^\d{4}-\d{2}-\d{2}$/);
  const active = normalizeWish({ title: "去云南", status: "active", doneAt: "2026-05-01" }, "w1");
  assert.equal(active.doneAt, null);
});

test("normalizeConfig 保留卡片开关与分类列表", () => {
  assert.deepEqual(normalizeConfig(undefined), { v: 2, cards: false, categories: ["buy", "go", "learn"] });
  assert.deepEqual(normalizeConfig({ currency: "USD", cards: true }), {
    v: 2,
    cards: true,
    categories: ["buy", "go", "learn"],
  });
  assert.deepEqual(normalizeConfig({ cards: "yes" }), { v: 2, cards: false, categories: ["buy", "go", "learn"] });
  assert.equal("currency" in normalizeConfig({ currency: "$" }), false);
  assert.deepEqual(normalizeConfig({ categories: ["buy", " 旅行 ", "旅行", "", 3] }).categories, ["buy", "旅行"]);
  assert.deepEqual(normalizeConfig({ categories: [] }).categories, ["buy", "go", "learn"]);
  assert.deepEqual(normalizeConfig({ categories: "x" }).categories, ["buy", "go", "learn"]);
});

test("normalizeCategories / availableCategories / categoryLabel", () => {
  const many = Array.from({ length: 20 }, (_, i) => `分类${i}`);
  assert.equal(normalizeCategories(many).length, MAX_CATEGORIES);
  const options = availableCategories(["buy", "旅行"], ["go", "旅行", "旧分类"], "zh");
  assert.deepEqual(options, [
    { value: "buy", label: "想买" },
    { value: "旅行", label: "旅行" },
    { value: "go", label: "想去" },
    { value: "旧分类", label: "旧分类" },
  ]);
  assert.equal(categoryLabel("learn", "en"), "To learn");
  assert.equal(categoryLabel("自定义", "en"), "自定义");
});

test("normalizeUi 只接受合法选项", () => {
  assert.deepEqual(normalizeUi({ status: "done", category: "go", sort: "stars" }), {
    status: "done",
    category: "go",
    sort: "stars",
  });
  assert.deepEqual(normalizeUi({ status: "x", category: " 旅行 ", sort: "amount" }), {
    status: "all",
    category: "旅行",
    sort: "recent",
  });
  assert.deepEqual(normalizeUi({ status: "x", category: "   ", sort: "amount" }), {
    status: "all",
    category: "all",
    sort: "recent",
  });
  assert.equal(normalizeUi({ sort: "progress" }).sort, "progress");
});

test("数值型进度：按累计值/目标值计算并兼容旧数据", () => {
  assert.equal(progressFromNumbers(30, 100), 30);
  assert.equal(progressFromNumbers(150, 100), 100);
  assert.equal(progressFromNumbers(10, 0), 0);
  assert.equal(roundNumber(0.1 + 0.2), 0.3);
  const numeric = normalizeWish(
    { title: "存钱", numeric: true, target: 500, current: 125, progress: 3, status: "active" },
    "w1",
  );
  assert.equal(numeric.numeric, true);
  assert.equal(numeric.target, 500);
  assert.equal(numeric.current, 125);
  assert.equal(numeric.progress, 25);
  const noTarget = normalizeWish({ title: "无目标", numeric: true, current: 5, progress: 40 }, "w2");
  assert.equal(noTarget.numeric, false);
  assert.equal(noTarget.target, 0);
  assert.equal(noTarget.progress, 40);
  const done = normalizeWish(
    { title: "完成", numeric: true, target: 10, current: 3, status: "done" },
    "w3",
  );
  assert.equal(done.progress, 100);
  assert.equal(done.current, 10);
});

test("clampProgress 取整并限制在 0–100", () => {
  assert.equal(clampProgress(45.6), 46);
  assert.equal(clampProgress(-3), 0);
  assert.equal(clampProgress(180), 100);
  assert.equal(clampProgress(Number.NaN), 0);
  assert.equal(clampProgress(Number.POSITIVE_INFINITY), 0);
});

test("progressOf 与 statsOf", () => {
  const wishes = [
    base({ id: "a", status: "done", progress: 100 }),
    base({ id: "b", status: "active", progress: 50 }),
    base({ id: "c", status: "active", progress: 80 }),
    base({ id: "d", status: "dropped", progress: 30 }),
    base({ id: "e", status: "active", progress: 0 }),
  ];
  assert.equal(progressOf(wishes[1]), 0.5);
  assert.equal(progressOf(wishes[3]), 0.3);
  const s = statsOf(wishes);
  assert.deepEqual(s, {
    total: 5,
    active: 3,
    done: 1,
    dropped: 1,
    avgProgress: 43,
    ratio: 0.2,
  });
  assert.equal(statsOf([]).ratio, 0);
  assert.equal(statsOf([base({ status: "done" })]).avgProgress, 0);
});

test("visibleWishes：状态、分类、搜索与排序", () => {
  const wishes = [
    base({ id: "1", title: "买相机", note: "拍星星", category: "buy", stars: 4, progress: 50, createdAt: 100 }),
    base({ id: "2", title: "去云南", note: "看洱海", category: "go", stars: 5, progress: 100, createdAt: 200 }),
    base({ id: "3", title: "学吉他", note: "每天练前奏", category: "learn", stars: 2, progress: 25, createdAt: 300, status: "done" }),
  ];
  const prefs = { status: "all", category: "all", sort: "recent" };
  assert.deepEqual(visibleWishes(wishes, prefs, "").map((w) => w.id), ["3", "2", "1"]);
  assert.deepEqual(visibleWishes(wishes, prefs, "云南").map((w) => w.id), ["2"]);
  assert.deepEqual(visibleWishes(wishes, prefs, "前奏").map((w) => w.id), ["3"]);
  assert.deepEqual(visibleWishes(wishes, { ...prefs, category: "buy", status: "active" }, "").map((w) => w.id), ["1"]);
  assert.deepEqual(visibleWishes(wishes, { ...prefs, sort: "stars" }, "").map((w) => w.id), ["2", "1", "3"]);
  assert.deepEqual(visibleWishes(wishes, { ...prefs, sort: "progress" }, "").map((w) => w.id), ["2", "1", "3"]);
  assert.deepEqual(visibleWishes(wishes, { ...prefs, status: "done" }, "").map((w) => w.id), ["3"]);
  const custom = [...wishes, base({ id: "4", title: "去西藏", category: "旅行", createdAt: 400 })];
  assert.deepEqual(visibleWishes(custom, { ...prefs, category: "旅行" }, "").map((w) => w.id), ["4"]);
});

test("clip / escapeHtml", () => {
  assert.equal(clip("abcdef", 4), "abc…");
  assert.equal(clip("abc", 4), "abc");
  assert.equal(escapeHtml(`<a "x" 'y' &>`), "&lt;a &quot;x&quot; &#39;y&#39; &amp;&gt;");
});

test("sidebarOf 与 buildWishCard", () => {
  assert.equal(sidebarOf([]), null);
  const wishes = [
    base({ id: "1", status: "done", stars: 5, progress: 100 }),
    base({ id: "2", title: "去云南", status: "active", stars: 4, progress: 60 }),
    base({ id: "3", title: "学吉他", status: "active", stars: 2, progress: 20 }),
  ];
  assert.deepEqual(sidebarOf(wishes), { value: "1/3" });
  const card = buildWishCard(wishes, "zh");
  assert.equal(card.title, "愿望清单");
  assert.equal(card.value, "1/3");
  assert.equal(card.progress, 1 / 3);
  assert.ok(card.text.includes("已实现 1 个愿望，还有 2 个在路上"));
  assert.ok(card.text.includes("¥") === false);
  assert.ok(card.html.includes("去云南"));
  assert.ok(card.html.includes("60%"));
  assert.ok(card.html.includes("wl-card"));
  assert.equal((card.html.match(/wl-item /g) || []).length, 2);
  assert.ok(card.html.includes("去云南"));
  assert.ok(card.html.includes("学吉他"));
  assert.ok(!card.html.includes("买一台相机"));
  assert.ok(card.html.includes("共 3"));
  assert.ok(!card.html.includes("/100"));
  const en = buildWishCard(wishes, "en");
  assert.ok(en.text.startsWith("1 wish achieved"));
  const empty = buildWishCard([], "zh");
  assert.equal(empty.value, "0/0");
  assert.equal(empty.progress, 0);
  const xss = buildWishCard(
    [base({ id: "x", title: '<img src=x onerror="alert(1)">', status: "active", stars: 5, progress: 10 })],
    "zh",
  );
  assert.ok(!xss.html.includes("<img"));
  assert.ok(xss.html.includes("&lt;img"));
});

console.log(`\n${passed} passed`);