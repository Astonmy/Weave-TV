# WeaveTV 设计语言

设计令牌的唯一实现是 [`apps/web/src/styles/tokens.scss`](../apps/web/src/styles/tokens.scss)，Element Plus / TDesign 的映射在 [`elementPlus.scss`](../apps/web/src/styles/elementPlus.scss)。**组件里不要再写死色值**，一律引用令牌；需要透明度时用 `color-mix()` 叠前景色，而不是新增十六进制。

## 1. 色彩

整体是**纯黑白双主题**：主色、强调色与语义色都使用灰阶，层级靠明度区分，不引入色相。

| 角色 | 暗色 | 浅色 |
| --- | --- | --- |
| 页面底 `--el-bg-color` | `#0b0b0c` | `#ffffff` |
| 抬升面 | `#131314` | `#fafafa` |
| 下沉面 | `#070708` | `#f4f4f5` |
| 浮层 / 卡片 | `#1a1a1b` | `#ffffff` |
| hover / active | `#1c1c1e` / `#26262a` | `#f4f4f5` / `#e4e4e7` |
| 描边 | `rgba(255,255,255,.09)` / 强调 `.18` | `#e4e4e7` / `#d4d4d8` |
| 正文 / 次要 / 占位 | `#f5f5f5` / `#a1a1a6` / `#71717a` | `#18181b` / `#52525b` / `#71717a` |
| 主色 | `#f5f5f5` | `#18181b` |

- **亮阶方向**：暗色主题下 `--el-color-primary-light-3…light-9` 是**逐级压暗**（`#d4d4d8 → #a1a1aa → #3f3f46 → #27272a → #18181b`）。Element Plus 把 light-9 当作"极浅填充"使用，若沿用浅色主题的递进方向会整块泛白。
- **语义色**：成功 `#3f3f46`、警告 `#71717a`、危险 `#18181b`、信息 `#a1a1aa`。仅用灰阶明度表达状态，Element Plus 的 light/dark 档同样为灰阶。
- **旧主题色迁移**：设置读取时将历史 `#409eff` 视为未设置，自动跟随黑白主题；其它自定义六位 hex 保持兼容。
- **品牌渐变** `--weave-gradient-brand` 只做明度过渡，仅用于强调点缀。
- **可访问性**：正文与背景对比度暗色 15.46、浅色 17.43，次级文字均 ≥ 4.8，达到 WCAG AA。焦点环统一 2px 主色 `:focus-visible` 描边，`prefers-reduced-motion: reduce` 下动效归零。

## 2. 形状与密度

- 圆角：`6 / 10 / 14 / 20 / pill`，卡片用 `lg`，面板用 `md`，控件用 `sm`。
- 间距以 4px 为基准：`4 8 12 16 20 24 32 40 48 64`。
- 窄屏优先用 `minmax(min(100%, Npx), 1fr)` 的网格，而不是媒体查询堆叠。

## 3. 文字

- 字族：`Inter` → `HarmonyOS Sans SC` → `PingFang SC` → `Microsoft YaHei` → 系统。
- 字号：`11 / 12 / 13 / 14 / 16 / 20 / 26 / 34`，正文用 13，卡片标题 14，区块标题 16–22。
- 行高：紧凑 1.25、正文 1.55；字重只用 400 / 500 / 600。

## 4. 图形

- 标志：[`packages/assets/logoMark.svg`](../packages/assets/logoMark.svg) 为白色圆角方块上的黑色鸟形，适合直接作为 `<img>` 或内联资源使用。
- **作为 `<img>` 引入时**在暗色主题下需反相，规则集中在 [`apps/web/src/styles/brand.scss`](../apps/web/src/styles/brand.scss)（`.logoFill/.brandLogo/.providerLogo/.catalogLogo/.sidebarLogo/.profileIcon img/.authLogo img`）。新增 `<img>` 用法请复用这些类名。
- 应用图标：[`packages/assets/logo.iconset`](../packages/assets/logo.iconset) 十个尺寸 + [`logo.ico`](../packages/assets/logo.ico) 需同步为白色圆角块 + 黑鸟；浏览器 favicon 已改为该极性。

## 5. 反例

以下目前**故意保留**，不是漏改：

- 取色盘色板与色环、更新弹窗的胶片海报插画、图表序列色 —— 属于内容本身。
- 会员卡红渐变 —— 自带亮/暗两套 `--bonusAccent*` 变量。
- 二维码白底 `#ffffff` —— 扫码需要。
