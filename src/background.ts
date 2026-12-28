/* 后台：NextTodo 开着时随它运行，不显示界面。
 * 处理 agent 动作；并每分钟兜底对齐一次侧栏计数与愿望卡片（页面写入后会立即对齐，这里防漏）。 */
import { setupActions } from "./actions";
import { CARD_NAME } from "./model";
import { refreshDecorations } from "./store";

setupActions();

const refresh = (): Promise<void> => refreshDecorations();

void refresh();
const timer = setInterval(() => void refresh(), 60_000);

nt.on("context", () => void refresh());
nt.on("card.refresh", () => {
  void refresh();
});
nt.on("card.action", ({ card }) => {
  if (card !== CARD_NAME) return;
  return refresh();
});

window.addEventListener("pagehide", () => clearInterval(timer));