/* 本地预览用的 NextTodo 宿主模拟：仅实现截图需要的 nt 接口与组件外观，不打包进插件。 */
(() => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.now();
  const demo = [
    {
      v: 1,
      id: "camera",
      title: "买一台富士相机",
      note: "攒了三个月的奖金，终于拿下",
      category: "buy",
      stars: 5,
      progress: 100,
      status: "done",
      createdAt: now - 2 * 60 * 60 * 1000,
      updatedAt: now - 10 * DAY,
      doneAt: "2026-12-18",
    },
    {
      v: 1,
      id: "dali",
      title: "去大理看一次洱海",
      note: "春天出发，环海骑行一圈",
      category: "go",
      stars: 5,
      progress: 65,
      status: "active",
      createdAt: now - 3 * DAY,
      updatedAt: now - 3 * DAY,
      doneAt: null,
    },
    {
      v: 1,
      id: "guitar",
      title: "学会弹《晴天》",
      note: "每周练三次，先把前奏弹顺",
      category: "learn",
      stars: 4,
      progress: 20,
      status: "active",
      createdAt: now - 2 * DAY,
      updatedAt: now - 2 * DAY,
      doneAt: null,
    },
    {
      v: 1,
      id: "dishwasher",
      title: "给爸妈换一台洗碗机",
      note: "双十一前攒够，过年回家装上",
      category: "buy",
      stars: 4,
      progress: 34,
      status: "active",
      createdAt: now - 1 * DAY,
      updatedAt: now - 1 * DAY,
      doneAt: null,
    },
  ];

  const memory = new Map();
  memory.set("config", { v: 1, cards: false });
  for (const w of demo) memory.set(`wish:${w.id}`, w);
  const deviceMemory = new Map([["ui", { status: "all", category: "all", sort: "recent" }]]);
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const listeners = new Map();

  window.__preview = { toasts: [], created: 0 };

  /* ── 组件外观 ── */

  class NtCard extends HTMLElement {
    constructor() {
      super();
      const root = this.attachShadow({ mode: "open" });
      root.innerHTML = `<style>
        :host {
          display: block;
          position: relative;
          background: var(--nt-surface);
          border-radius: var(--nt-radius);
          box-shadow: var(--nt-card-edge);
          -webkit-backdrop-filter: var(--nt-card-backdrop);
          backdrop-filter: var(--nt-card-backdrop);
        }
      </style><slot></slot>`;
    }
  }

  class NtProgress extends HTMLElement {
    static get observedAttributes() {
      return ["value", "max", "color"];
    }
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
    }
    connectedCallback() {
      this.render();
    }
    attributeChangedCallback() {
      this.render();
    }
    render() {
      const max = Number(this.getAttribute("max") ?? 1);
      const value = Number(this.getAttribute("value") ?? 0);
      const ratio = Number.isFinite(max) && max > 0 && Number.isFinite(value) ? Math.min(1, Math.max(0, value / max)) : 0;
      this.shadowRoot.innerHTML = `<style>
        :host { display: block; width: 100%; }
        .track { height: 6px; border-radius: var(--nt-radius-button, 999px); background: color-mix(in srgb, var(--nt-text) 10%, transparent); overflow: hidden; }
        .fill { height: 100%; width: ${(ratio * 100).toFixed(2)}%; border-radius: inherit; background: var(--nt-primary); }
      </style><div class="track"><div class="fill"></div></div>`;
    }
  }

  class NtSelect extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._options = [];
      this._value = "";
      this._html = "";
      this._wired = false;
    }
    connectedCallback() {
      if (!this._wired) {
        this._wired = true;
        if (!this._options.length && this.querySelectorAll("option").length > 0) {
          this._readLightOptions();
        }
      }
      this.render();
    }
    set innerHTML(html) {
      this._html = String(html ?? "");
      this._options = [];
      const box = document.createElement("div");
      box.innerHTML = this._html;
      for (const opt of box.querySelectorAll("option")) {
        this._options.push({ value: opt.getAttribute("value") ?? opt.textContent, label: opt.textContent ?? "" });
      }
      if (!this._options.some((o) => o.value === this._value)) {
        this._value = this._options[0]?.value ?? "";
      }
      this.render();
    }
    get innerHTML() {
      return this._html;
    }
    _readLightOptions() {
      this._options = [];
      for (const opt of this.querySelectorAll("option")) {
        this._options.push({ value: opt.getAttribute("value") ?? opt.textContent, label: opt.textContent ?? "" });
      }
      if (!this._options.some((o) => o.value === this._value)) {
        this._value = this._options[0]?.value ?? "";
      }
    }
    set value(v) {
      this._value = String(v ?? "");
      this.render();
    }
    get value() {
      return this._value;
    }
    render() {
      const label = this._options.find((o) => o.value === this._value)?.label ?? "";
      this.shadowRoot.innerHTML = `<style>
        :host { display: inline-block; vertical-align: middle; }
        .box {
          display: flex; align-items: center; justify-content: space-between; gap: 6px;
          min-height: 44px; padding: 0 12px; box-sizing: border-box;
          border: 1px solid var(--nt-outline-variant); border-radius: var(--nt-radius-small);
          background: var(--nt-surface); color: var(--nt-text);
          font-size: 14px; line-height: 1.2;
        }
        .label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        svg { flex: none; width: 16px; height: 16px; stroke: var(--nt-text-variant); stroke-width: 1.8; fill: none; stroke-linecap: round; stroke-linejoin: round; }
      </style><div class="box"><span class="label"></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg></div>`;
      this.shadowRoot.querySelector(".label").textContent = label;
    }
  }

  class NtEmpty extends HTMLElement {
    constructor() {
      super();
      const root = this.attachShadow({ mode: "open" });
      root.innerHTML = `<style>
        :host { display: block; text-align: center; color: var(--nt-text-variant); }
        .icon { width: 44px; height: 44px; margin: 0 auto 10px; color: var(--nt-outline); }
        svg { width: 100%; height: 100%; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
        .text { font-size: 14px; line-height: 1.6; }
      </style><div class="icon"><svg viewBox="0 0 48 48" aria-hidden="true"><rect x="10" y="10" width="28" height="28" rx="7"/><path d="M17 21h14M17 28h9"/></svg></div><div class="text"><slot></slot></div>`;
    }
  }

  class NtSwitch extends HTMLElement {
    static get observedAttributes() {
      return ["checked"];
    }
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._checked = false;
    }
    connectedCallback() {
      this._checked = this.hasAttribute("checked");
      this.render();
      this.addEventListener("click", () => {
        this._checked = !this._checked;
        this.render();
        this.dispatchEvent(new Event("change"));
      });
    }
    get checked() {
      return this._checked;
    }
    set checked(v) {
      this._checked = Boolean(v);
      this.render();
    }
    render() {
      this.shadowRoot.innerHTML = `<style>
        :host { display: inline-block; width: 46px; height: 44px; position: relative; cursor: pointer; }
        .track { position: absolute; top: 10px; left: 0; right: 0; height: 24px; border-radius: 999px; background: color-mix(in srgb, var(--nt-text) 20%, transparent); transition: background .15s; }
        :host([checked]) .track, .on .track { background: var(--nt-primary); }
        .knob { position: absolute; top: 13px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: var(--nt-surface); box-shadow: 0 1px 2px rgba(0,0,0,.2); transition: left .15s; }
        .on .knob { left: 25px; }
      </style><div class="${this._checked ? "on" : ""}"><div class="track"></div><div class="knob"></div></div>`;
      if (this._checked) this.setAttribute("checked", "");
      else this.removeAttribute("checked");
    }
  }

  class NtChip extends HTMLElement {
    constructor() {
      super();
      const root = this.attachShadow({ mode: "open" });
      root.innerHTML = `<style>
        :host {
          display: inline-flex; align-items: center; justify-content: center;
          min-height: 38px; padding: 0 14px; box-sizing: border-box;
          border-radius: var(--nt-radius-button); background: var(--nt-surface-container);
          color: var(--nt-text); font-size: 13px; font-weight: 500; line-height: 1.2; white-space: nowrap;
        }
        :host([selected]) { background: var(--nt-primary-container); color: var(--nt-on-primary-container); font-weight: 600; }
      </style><slot></slot>`;
    }
  }

  class NtStepper extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._value = 0;
    }
    connectedCallback() {
      this._min = Number(this.getAttribute("min") ?? 0);
      this._max = Number(this.getAttribute("max") ?? 100);
      this._step = Number(this.getAttribute("step") ?? 1);
      this._value = Number(this.getAttribute("value") ?? this._min);
      this.render();
      this.addEventListener("click", (e) => {
        const btn = e.target.closest?.("button");
        if (!btn) return;
        const dir = btn.dataset.dir === "inc" ? 1 : -1;
        this.value = Math.min(this._max, Math.max(this._min, this._value + dir * this._step));
        this.dispatchEvent(new Event("change", { bubbles: true }));
      });
    }
    get value() { return this._value; }
    set value(v) { this._value = Number(v); this.render(); }
    render() {
      this.shadowRoot.innerHTML = `<style>
        :host { display: inline-flex; align-items: center; gap: 4px; min-height: 44px; }
        button { width: 44px; height: 44px; border: 0; border-radius: var(--nt-radius-small); background: var(--nt-surface-container); color: var(--nt-text); font-size: 20px; line-height: 1; cursor: pointer; }
        .val { min-width: 44px; text-align: center; font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--nt-text); }
      </style><button type="button" data-dir="dec" aria-label="减少">−</button><span class="val"></span><button type="button" data-dir="inc" aria-label="增加">＋</button>`;
      this.shadowRoot.querySelector(".val").textContent = String(this._value);
    }
  }

  if (!customElements.get("nt-card")) customElements.define("nt-card", NtCard);
  if (!customElements.get("nt-chip")) customElements.define("nt-chip", NtChip);
  if (!customElements.get("nt-stepper")) customElements.define("nt-stepper", NtStepper);
  if (!customElements.get("nt-progress")) customElements.define("nt-progress", NtProgress);
  if (!customElements.get("nt-select")) customElements.define("nt-select", NtSelect);
  if (!customElements.get("nt-empty")) customElements.define("nt-empty", NtEmpty);
  if (!customElements.get("nt-switch")) customElements.define("nt-switch", NtSwitch);

  /* ── nt 接口 ── */

  const formatDay = (day) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day ?? ""));
    if (!m) return String(day ?? "");
    return `${Number(m[2])}月${Number(m[3])}日`;
  };

  window.nt = {
    context: {
      language: "zh",
      layout: "phone",
      theme: { base: "paper", controls: "paper", motion: "paper", dark: false },
      place: "page",
    },
    id: () => `preview-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    storage: {
      async keys() {
        return [...memory.keys()];
      },
      async get(key) {
        return clone(memory.get(key) ?? null);
      },
      async set(key, value) {
        memory.set(key, clone(value));
        window.__preview.created += 1;
      },
      async remove(key) {
        memory.delete(key);
      },
    },
    device: {
      storage: {
        async get(key) {
          return clone(deviceMemory.get(key) ?? null);
        },
        async set(key, value) {
          deviceMemory.set(key, clone(value));
        },
      },
    },
    sidebar: {
      async get() {
        return null;
      },
      async set() {},
    },
    cards: {
      async list() {
        return [];
      },
      async set() {},
    },
    ui: {
      async toast(msg) {
        window.__preview.toasts.push(msg);
      },
      async confirm() {
        return true;
      },
      async openUrl() {},
      onBack() {
        return () => {};
      },
      async sound() {},
    },
    format: {
      async date(day) {
        return formatDay(day);
      },
    },
    actions: {
      handle() {},
    },
    on(event, handler) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(handler);
    },
  };
})();