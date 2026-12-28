# 愿望清单（MyList100 Wishlist）开发说明

本文面向维护者，不打包进插件包；给用户看的说明在 `README.md` / `README.en.md`。插件严格按 NextTodo 官方插件规范（接口 1.8，`@nexttodo/plugin@1.8.0`）开发。

## 功能与边界

- 愿望数量不限，每个愿望有标题、分类（内置 buy/go/learn/do/other，对应想买/想去/想学/想做/其他；默认只启用前三个，其余和自定义分类都在配置里）、心愿值 1–5 星、实现进度（普通为 0–100% 整数，数值型由累计值/目标值自动计算）、备注、状态（愿望中 / 已实现 / 已放弃）。不记金额、不记链接。
- 所有数据存在插件自己的 `nt.storage` 里，不读取、不写入 NextTodo 事项、标签或文件夹，因此 `plugin.json` 不申请任何权限，也不访问网络。
- 扩展点：页面 `wishlist`（`index.html`）、设置页 `settings.html`、后台 `background.html`、卡片样式 `cards.css`、agent 动作 5 个（`wishlist`、`add_wish`、`update_wish`、`set_wish_status`、`delete_wish`）。

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `src/model.ts` | 纯函数：类型、校验与旧数据迁移、进度与统计、筛选排序、侧栏内容、卡片 HTML 生成 |
| `src/store.ts` | 存储读写（每个愿望一个键）、配置、本机界面偏好、侧栏和卡片对齐、`pushDecorations` / `refreshDecorations` |
| `src/main.ts` | 主页面：总览卡、搜索筛选排序卡、列表、新建/编辑表单、状态操作、`nt.ui.onBack` 返回 |
| `src/settings.ts` | 设置页：愿望卡片开关，点“保存”一次写入 |
| `src/actions.ts` | 5 个 agent 动作的参数校验与执行，返回前完成写入 |
| `src/background.ts` | 注册动作、启动时及每分钟对齐侧栏计数与愿望卡片、响应 `context` / `card.refresh` / `card.action` |
| `src/style.css`、`cards.css` | 页面与卡片样式，颜色/圆角只用 `--nt-*` 公开变量 |
| `tests/run.mjs` | `model.ts` 纯逻辑测试（Node 22 原生加载 `.ts`） |
| `tests/preview/` | 本地预览壳（模拟 `nt` 与主题变量），输出到被忽略的 `tests/preview/out/`，仅用于无真机时检查布局 |
| `screenshots/` | 插件展示截图，路径写在 `plugin.json` 的 `screenshots` |

## 数据与存储

- 愿望：键 `wish:<id>`，值为 `{v:1,id,title,note,category,stars,progress,status,createdAt,updatedAt,doneAt}`；`category` 为内置标识（buy/go/learn/do/other）或自定义分类名称，自定义名称最多 12 字；`progress` 为 0–100 的整数百分比；`numeric` 为是否数值型；`target` 为目标值（仅数值型时 >0）；`current` 为累计值（仅数值型时使用，可为小数）；数值型保存时 `progress = clamp(round(current / target * 100))`；`doneAt` 为本地日期 `YYYY-MM-DD`，只有 `status === "done"` 时有值。读取时 `normalizeWish` 逐条校验并夹紧范围，坏记录跳过。
- 兼容旧版：1.0.1 及更早的存储里有 `target` / `saved` / `link` 而无 `progress`，读取时按 `saved ÷ target` 折算百分比（旧版 `done` 且没有金额时记 100%），旧 `link` 直接丢弃；设置里的旧 `currency` 字段在 `normalizeConfig` 中被忽略。
- 配置：键 `config`，`{v:1, cards}`；`cards` 默认 `false`。
- 本机界面偏好：`nt.device.storage` 的 `ui`，`{status, category, sort}`；排序只有 `recent` / `stars` / `progress`，旧值 `amount` 自动回退到 `recent`。
- 上限常量：标题 80 字、备注 500 字、分类 12 个（每个 12 字）、进度 `0..100`（步进 5%）；愿望数量无上限。
- 标记为已实现时进度记为 100%；恢复为愿望中后保持 100%，可在编辑页或通过 action 再调整。
- 单键写入，总量远低于 1 MB；每个愿望独立键，改一条只写一条。

## 写入预算与事件

- 宿主硬上限是每设备每分钟 60 次写入（页面 `nt.storage`/`nt.sidebar`/`nt.cards` 与后台合计）。一次保存最多写 1 条愿望，随后 800ms 防抖调用 `refreshDecorations`，且只在值有变化时才写 `nt.sidebar.set` 或 `nt.cards.set`。
- 后台每分钟兜底对齐一次，同样只在变化时写；不使用短于 1 分钟的定时器。
- 卡片只在 `config.cards === true` 时发布；关闭时若已有卡片则撤下。卡片展示总览以及全部未完成（愿望中）愿望列表（按心愿值和创建时间排序），每项列出标题（截 24 字）、红色星星、分类与进度；已实现/已放弃不出现在列表里。HTML 超过 15000 字节预算时截断并显示“另有 N 个未完成愿望未显示”。卡片 HTML 固定结构且全部转义，不包含用户输入的原始 HTML；`cards.css` 小于 8 KB。
- 页面监听 `data` 只重读重画，不在事件中写数据；后台监听 `context`、`card.refresh`、`card.action`，页面 `pagehide` 时清掉定时器。
- 设置页不每次操作就写存储，而是点“保存”一次性写入，避免触发每分钟 60 次的上限。

## 界面与主题兼容

- 页面不涂底色；总览卡、搜索/筛选卡、愿望卡、空状态卡、表单卡、状态卡、设置卡都用插件自带的 `.card`，按官方示例插件 habits 的写法：`border-radius: var(--nt-radius); background: var(--nt-group); box-shadow: var(--nt-card-edge); -webkit-backdrop-filter/backdrop-filter: var(--nt-card-backdrop)`。这样卡片的纸面/毛玻璃材质跟着主题走：主题有背景图或玻璃效果时，半透明纸面透出背景、和宿主原生卡片一致；主题是纯色时就是主题卡片底色。
- 1.0.2 用的 `<nt-card>` 在真机主题（国风雅韵）下渲染成不透明的米白圆角块，既不透背景也不吃 `--nt-group` / `--nt-card-backdrop`，还会把设置卡顶部说明文字顶出裁剪；1.0.3 起不再使用 `<nt-card>`，也不自己叠 `color-mix(..., transparent)` 假透明。
- 筛选使用宿主组件 `<nt-chip selected>`，进度输入使用 `<nt-stepper>`，下拉使用 `<nt-select>`，进度条使用 `<nt-progress>`，空状态使用 `<nt-empty>`，开关使用 `<nt-switch>`，不再自己画一套筛选胶囊。
- 自定义块（分类小标签、次要按钮）使用 `--nt-surface-container` 等主题底色变量，不用半透明叠色；错误状态用 `--nt-error-container` / `--nt-error`。
- 心愿值点亮时固定使用 `var(--nt-color-red)`（主题的 14 个预设色之一，跟随深浅色但保持红色），不随主题主色/警告色变化，列表卡片和表单星级选择器一致。
- 宿主已经提供页面顶部标题栏（列表页标题、表单页返回箭头和标题、设置面板标题），插件页内不再重复渲染同名大标题；表单的返回由 `nt.ui.onBack` 接管。
- 手机页面底部留出悬浮导航栏与安全区的高度（`calc(104px + env(safe-area-inset-bottom))`），最后一张卡片和保存按钮不会被底栏压住。

## 本地校验

```bash
npm install
npm run build            # tsc && nexttodo-plugin build，输出 dist/plugin.zip
node tests/run.mjs       # 10 项 model 纯逻辑测试
npm run check -- --strict
```

`npm run test` 等于先 `npm run build` 再 `node tests/run.mjs`。

## 截图说明（重要）

- `screenshots/` 里当前三张为 1.0.7 界面真机截图（顺序：列表主页 `phone-list.webp`、设置页 `phone-settings.webp`、桌面小组件 `phone-widget.webp`），均为 1280×2772 WebP（每张 ≤1 MB）；主页必须放第一张。
- `tests/preview/` 本地预览壳（`nt-mock.js` 模拟 `nt` 接口和 `<nt-card>` / `<nt-chip>` / `<nt-stepper>` / `<nt-select>` / `<nt-progress>` / `<nt-empty>` / `<nt-switch>` 等组件外观，`theme.css` 提供近似浅色主题的 `--nt-*` 变量，`render.py` 用 Playwright 渲染构建产物）只用于无真机时检查布局，输出到 `tests/preview/out/`，不写入 `screenshots/`，也不代表真机界面。

真机验收清单（1.0.5）：

1. 全新安装后页面显示总览卡（空数据为 0/4 之类）与空状态卡，点「新愿望」弹出表单，新增一条后卡片出现；点圆圈标记已实现，记录日期、进度变 100%、播放完成音；再点恢复。
2. 编辑页进度用 −/＋ 步进，保存后卡片进度条与文字同步；心愿值点亮为红色，切换主题或深浅色后仍是红色。
3. 搜索标题与备注、按状态/分类筛选、按最近/心愿值/进度排序均生效；杀掉 App 重开后本机筛选偏好保留。
4. 满 100 条后「新愿望」禁用；删除后恢复可用。
5. 设置页只剩“启用愿望卡片”，保存后侧栏计数与卡片出现；关闭后卡片撤下；恢复默认后仍需点保存。
6. 换成带背景图的主题（如国风雅韵）和浅/深色，检查总览卡、筛选卡、愿望卡、空状态、表单、设置页没有文字直接浮在背景图上、没有被吞掉或对比度不足的地方。
7. 主页面总览卡右上角不再有“新愿望”按钮；空列表用“写下第一个愿望”，有愿望后用列表底部的“＋ 新愿望”，满 100 条时按钮禁用并提示。
8. 进度条拖动可改 0–100%（5% 一档）；勾选“数值型”后出现目标值/累计值/变动值三栏，填 目标 100、累计 40、变动 -10，进度条和百分比实时显示 30%；保存后卡片显示“累计 30 / 目标 100 · 30%”；变动值留空按 0 处理，目标值 ≤0 或累计结果 <0 时提示错误不保存。
9. 设置页分类默认只有想买、想去、想学；添加“旅行”并保存后，新愿望表单下拉和列表分类筛选出现“旅行”；删除“想学”并保存后，新愿望下拉里不再有它，旧愿望仍显示“想学”且可筛选；删到只剩一个时提示不能继续删。
10. 助手调用 `wishlist` 能列出愿望（含 progress、avg_progress）；`add_wish` / `update_wish` 的 progress 接受 0–100 整数；`set_wish_status` 设 done 后进度为 100%；增删改后页面能同步刷新。
11. 从 1.0.1 覆盖升级：旧愿望的 target/saved 自动折算进度，原链接不再显示，旧筛选排序“金额”回退为“最近添加”。

## 发布流程

1. `plugin.json` 的 `version` 与仓库 tag 保持一致（当前 `1.0.5` 对应 tag `v1.0.5`），tag 注释写本次更新内容。
2. 推送 tag 后 `.github/workflows/release.yml` 会 `npm ci`、校验 tag 版本、构建、严格检查，并用 `gh release create` 把 `dist/plugin.zip` 发布到 Release。
3. 进社区列表需向 `JunieXD/nexttodo-plugins` 提 PR，在 `plugins/meng-yu-li/nexttodo-mylist100.json` 添加条目（`name`、`description`、`author`、`categories`、`screens`、`added`），字段与现有条目保持一致。

## 版本记录

- **1.0.5**：主页面总览卡去掉右上角“＋ 新愿望”（避免和空列表按钮重复），列表底部新增“＋ 新愿望”按钮；表单进度改为可拖动进度条（5% 一档），旁边加“数值型”勾选框，勾选后显示目标值 / 累计值 / 变动值三栏（变动值可为负，加到累计值上），实时按 累计值 ÷ 目标值 计算进度；卡片数值型显示“累计 X / 目标 Y · 百分比”；数据模型增加 numeric/target/current 并兼容旧数据与助手动作。
- **1.0.4**：分类改为可自定义：默认只保留想买、想去、想学三个，设置页可添加（最多 12 个、每个最长 12 字）和删除分类，删除分类不改动已有愿望；列表筛选、表单下拉、助手动作（wishlist 返回当前分类，add_wish/update_wish/wishlist 接受分类名称或标识）同步支持；配置升到 v2 并兼容旧配置与旧数据。
- **1.0.3**：修复自定义主题背景下卡片材质不兼容：弃用不透明的 `<nt-card>`，改用官方示例的 `.card`（`--nt-group` + `--nt-card-edge` + `--nt-card-backdrop`），总览、筛选、愿望、空状态、表单、状态、设置卡都会跟随主题背景图/毛玻璃/深浅色；同时解决设置卡顶部说明文字被裁剪。
- **1.0.2**：去掉目标金额、已攒金额、链接和设置里的货币符号，改为每个愿望一个 0–100% 的进度（表单用 `<nt-stepper>` 按 5% 调整，卡片和总览显示进度条与平均进度）；筛选改用宿主 `<nt-chip>`、搜索与筛选放进 `<nt-card>`、空状态放进 `<nt-card>`，所有内容落在主题卡片上以兼容任意主题背景；心愿值点亮固定用 `--nt-color-red` 显示红色；排序改为最近添加 / 心愿值 / 进度。
- **1.0.1**：去掉与宿主标题栏重复的列表/表单/设置标题，加宽排序下拉框，底部留白避开悬浮导航栏；改用用户提供的真机截图。
- **1.0.0**：首个版本，愿望清单、心愿值、目标金额 / 已攒金额、链接、状态、筛选排序、设置、卡片与 5 个 agent 动作。

### 1.0.6
- 取消愿望数量 100 条上限：删除 `MAX_WISHES` 及列表新增、表单提交、助手 `add_wish` 里的上限拦截，总览卡去掉 `当前 / 100` 胶囊。
- 小组件卡片不再只显示“下一个”，改为总览 + 全部愿望列表（按状态、心愿值、创建时间排序），每项显示标题、心愿值、分类、状态与进度；超出 16 KB 预算的极端情况会注明未显示的剩余数量。
- 测试补充卡片包含全部愿望且不含 `/100` 的断言。

### 1.0.7
- 小组件卡片改为只列出全部未完成（愿望中）的愿望，不再包含已实现和已放弃；没有未完成愿望时显示“没有未完成的愿望”。
- 卡片列表按心愿值、创建时间排序，超 16 KB 预算时提示剩余未完成愿望数量。
- 测试断言卡片只包含未完成愿望、排除已实现愿望。

### 1.0.8
- 将插件展示截图替换为三张 1.0.7 真机截图：列表主页面（第一张）、设置页、桌面小组件。
