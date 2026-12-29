# Web component library selection（别从零手搓组件）

来源：X @awe0_io 2026-12-24 帖（38 秒旅行预订界面视频 + 10 个 GitHub 链接），经 aixsolo.com 2026-12-25 转述核对。10 个库均为 MIT、无归档、无付费 key、无 cookie/反爬。本技能是本地方法改写，不含第三方代码；真正引入依赖时逐个再审版本、体积、许可证并钉版本。

## 选型表（交互 → 首选库 → 框架）

| 交互 | 库 | 框架 | 备注 |
|---|---|---|---|
| 消息弹窗 toast | sonner | React | 有主见的样式，改品牌色即可 |
| 命令面板/搜索 ⌘K | cmdk | React | 兼无障碍 combobox |
| 验证码 OTP | input-otp | React | 无样式零依赖 |
| 数字滚动 | @number-flow/react | React/Vue/Svelte/原生 | 价格/用量变化 |
| 轮播 | embla-carousel | 多框架 | 滑动+箭头+圆点 |
| 拖拽排序 | @dnd-kit/react | 核心框架无关 | 键盘可达是关键 |
| 日历/日期区间 | react-day-picker | React | v10 包名 @daypicker/react |
| 拖放上传 | react-dropzone | React | 进度条自己接 |
| 表格排序筛选 | @tanstack/react-table | 多框架 | 无样式逻辑层 |
| 气泡/下拉定位 | @floating-ui/react 或 /dom | React/原生 JS | 碰撞翻转、贴边 |

## 决策规则

- 新 React/TS 项目（落地页、后台、小工具、接单）：上表交互直接指定库名写进任务说明，不让 AI 从零手写动画、键盘、无障碍细节；样式按项目 token 改，行为沿用库。
- BotWork/Life 现有前端是原生 JS + 旧 WebView（Chrome 101，无 dvh/color-mix）：不为单个组件引入 React。优先借行为规范自研等价实现（见 command_palette_toast_otp、drag_drop_carousel_upload、data_table_datepicker_floating 三个配套技能）；确需库时只选原生入口（floating-ui/dom、embla、number-flow 原生、dnd-kit core），先量体积和旧 WebView 兼容，钉版本、留 LICENSE。
- 引入任何依赖前：核许可证（MIT 可商用）、最近维护、包体积、传递依赖数；锁文件提交；不跑未审 postinstall 脚本之外的东西；CDN 引入要 SRI 或自托管。
- 一个交互只选一个库，不叠两套 toast/定位/拖拽实现；已有自研组件能用就不换，换要说明收益。

## 验证

- 键盘全程可达（Tab/方向键/Esc/Enter）、触摸滑动、320px 窄宽、深浅两主题、减少动态效果偏好下不晕。
- 截图验收交互中状态（打开的面板、拖拽中、上传中），不只截静态首屏。
