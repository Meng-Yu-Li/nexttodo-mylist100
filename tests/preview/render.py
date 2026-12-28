"""本地开发预览脚本：用模拟宿主渲染打包后的 dist/plugin/index.html，输出到 tests/preview/out/。
仅用于开发时检查布局，不写入 screenshots/，也不代表真实 NextTodo 真机界面。
运行：python3 tests/preview/render.py
"""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / "dist" / "plugin" / "index.html"
PREVIEW = ROOT / "tests" / "preview"
SHOTS = PREVIEW / "out"


def build_harness() -> Path:
    html = DIST.read_text(encoding="utf-8")
    inject = (
        '<link rel="stylesheet" href="theme.css">\n'
        '<script src="nt-mock.js"></script>\n'
    )
    if "</head>" not in html:
        raise SystemExit("dist/plugin/index.html 缺少 </head>")
    html = html.replace("</head>", inject + "</head>", 1)
    out = PREVIEW / "_harness.html"
    out.write_text(html, encoding="utf-8")
    return out


def main() -> None:
    SHOTS.mkdir(exist_ok=True)
    harness = build_harness()
    url = harness.as_uri()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/local/bin/chromium", args=["--no-sandbox", "--font-render-hinting=none"])

        # 手机：列表页
        phone = browser.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=1)
        phone.goto(url)
        phone.wait_for_selector(".wish-card")
        phone.wait_for_timeout(500)
        phone.screenshot(path=str(SHOTS / "phone-list.png"))

        # 手机：新建愿望表单（填好示例内容，展示表单样式）
        phone.click("#list-add-btn")
        phone.wait_for_selector("#f-title")
        phone.fill("#f-title", "去大理看一次洱海")
        phone.eval_on_selector("#f-category", "el => { el.value = 'go'; }")
        phone.click('.star-btn[data-star="5"]')
        phone.eval_on_selector("#f-progress-slider", "el => { el.value = 65; el.dispatchEvent(new Event('input')); }")
        phone.fill("#f-note", "春天出发，环海骑行一圈")
        phone.eval_on_selector("#search", "el => el.blur()")
        phone.wait_for_timeout(300)
        phone.screenshot(path=str(SHOTS / "phone-form.png"))

        # 桌面：列表页（更宽的窗口）
        desk = browser.new_page(viewport={"width": 1280, "height": 860}, device_scale_factor=1)
        desk.goto(url)
        desk.wait_for_selector(".wish-card")
        desk.wait_for_timeout(500)
        desk.screenshot(path=str(SHOTS / "desktop-list.png"))

        browser.close()
    print("rendered:", ", ".join(p.name for p in sorted(SHOTS.glob("*.png"))))


if __name__ == "__main__":
    main()