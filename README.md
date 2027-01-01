# 屏幕时间统计器 · Screen Time Tracker

一款 Windows 桌面端应用使用时间统计工具：自动记录前台应用的使用时长，按应用、分类、日 / 周 / 月与小时维度展示趋势，所有数据只保存在本机。

[![CI](https://github.com/jiiio9/screen-time-tracker/actions/workflows/ci.yml/badge.svg)](https://github.com/jiiio9/screen-time-tracker/actions/workflows/ci.yml)

![屏幕时间统计器主界面](docs/screenshots/main.png)

## 功能

- **自动追踪**：定时读取前台窗口所属进程，切到后台或托盘后继续记录；超过 5 分钟无键鼠输入自动判定为空闲，不计入时长。
- **跨天 / 跨小时结算**：午夜自动切分会话；跨越整点的会话按小时拆分，避免单小时统计超过 60 分钟。
- **多维度看板**：今日概览（总时长、应用排行、分类占比）、柱状图、环形图、热力图、多日对比、按小时分布。
- **自动分类**：内置浏览器 / 办公工具 / 开发工具 / 社交通讯 / 游戏娱乐 / 影音媒体 / 系统工具 / 其他等分类规则，可手动改名、改分类、隐藏不想统计的应用。
- **数据安全**：sql.js 数据库保存在本地；每 30 秒原子落盘（临时文件 + `fsync` + 重命名），保留滚动备份，数据库损坏时自动隔离坏文件并重建。
- **桌面体验**：无边框窗口、系统托盘（关闭窗口不退出）、单实例运行、多套主题、窗口透明度调节、开机自启。

## 界面与模块

```
main.js / preload.js        Electron 主进程、托盘、IPC 与预加载桥
src/
├── database.js             sql.js 数据层：建表 / 迁移 / 原子保存 / 损坏恢复
├── tracker.js              前台窗口采集（PowerShell + Win32）、空闲判定、会话切分
├── analytics.js            今日 / 日 / 周 / 月 / 小时 / 对比 等聚合查询
└── categories.js           分类规则、自定义分类、应用自动归类
renderer/
├── app.js                  页面路由与状态
├── charts.js               图表封装（Chart.js）
├── themes.js               主题配置
└── components/             dashboard / summary / comparison / settings / bar-chart
test/core.test.js           核心逻辑测试（Node 内置 test runner）
```

## 技术栈

Electron 33 · 原生 HTML/CSS/JS · Chart.js 4 · sql.js（WebAssembly SQLite）· Win32（C# P/Invoke，经 PowerShell 调用）

## 技术要点

- **纯本地、无后端**：不需要账号和服务器，数据库文件位于 Electron `userData` 目录下的 `screen-time-data.db`。
- **掉电安全**：针对“写一半断电导致数据库大小正确但内容全零”的真实事故，采用临时文件 + `fsync` + 原子重命名，并保留 `.bak` 滚动备份与损坏隔离。
- **轮询防重入**：采集间隔 3 秒，完成前不重复发起；忽略系统进程；单次会话不足 2 秒不落库。
- **可测试性**：数据层支持注入数据目录，核心逻辑无需打开 Electron 窗口即可运行测试。

## 运行与构建

预构建的便携版可从 [Releases](https://github.com/jiiio9/screen-time-tracker/releases/latest) 下载（`ScreenTimeTracker.exe`）。

```bash
npm install        # 安装依赖
npm start          # 开发运行
npm test           # 运行核心逻辑测试
npm run build      # 打包 Windows 便携版（electron-builder）
npm run build:installer
```

> 仅支持 Windows：前台窗口与空闲时间采集依赖 Win32 API。

## 已知限制

- 只按前台窗口进程名统计，不记录窗口标题、网址或具体文档内容。
- 采集使用 PowerShell 调用 Win32 API，首次轮询有约几十到几百毫秒延迟。
- 自动分类基于关键词，个别进程可能归到“其他”，可在设置中手动调整。
- 未做 exe 代码签名，SmartScreen 可能提示未知发布者。

## 工程亮点

- **采集、存储、分析、图表四层分离**：`tracker.js` 只产出会话事件，`database.js` 负责 sql.js 持久化与损坏恢复，`analytics.js` 是不依赖 Electron 的纯聚合函数，`charts.js` 只消费聚合结果，因此 13 项核心测试可在无图形环境下运行。
- **用“会话”而非“累计秒数”建模**：每次前台切换产生带起止时间的会话，跨午夜/跨整点由数据库层切分，使任意时间范围与小时的统计都能由同一份明细推导出来。
- **掉电安全写入**：先写临时文件并 `fsync`，再原子重命名覆盖主库，同时保留滚动 `.bak`；启动时若发现损坏库会自动隔离并重建，避免统计进程把坏文件越写越大。
- **打包取舍**：当前 Windows 构建关闭了 `signAndEditExecutable`（本机无管理员权限解压 winCodeSign 工具），因此 exe 不内嵌图标/版本元数据且未签名；应用运行时的窗口图标由 Electron 单独加载，不影响功能。
- **已知局限**：只按进程名统计，不读取窗口标题、网址或文档内容；无键鼠输入超过 5 分钟视为空闲，因此挂机看视频的时间可能被少计。

## AI 辅助声明

本项目在开发过程中使用了 AI 编程助手辅助完成部分代码编写、问题排查、测试补充与文档整理。AI 仅作为提升效率的辅助工具，项目的需求定义、方案取舍、测试验证与最终发布由作者负责；AI 辅助产出的内容可能存在疏漏，欢迎通过 Issue 反馈。

## License

[MIT](LICENSE) © 2027 Jiiio9
