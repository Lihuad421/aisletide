# AisleTide 仓潮

**复核台停线后，换一套派单规则能挽救多少订单，又会让哪一单失约？**

[打开在线演练](https://lihuad421.github.io/aisletide/) · [产品取舍与试点方案](PRODUCT.md) · [计算模型、约束和数据字典](MODEL.md) · [MIT](LICENSE)

![仓潮，左侧为第 173 步合成仓库，右侧为冻结既有派单后的两组准时交付数](preview.svg)

A replayable multi-robot operations lab. Fork a running shift without rewriting past dispatches, inspect who loses service, and evaluate the chosen switch time on unseen synthetic shifts.

仓潮面向仓配运营、调度算法和履约产品三方。输入一批任务、一个故障和一个决策时刻，输出两份逐步轨迹、逐单得失和一份可以复算的复盘报告。浏览器和命令行运行同一份模型，演练不下发任何设备指令。

## 一次停线，三个决定

1. **当班能否改派？** 默认第 100 步，P2 停线。14 笔已派任务保留承诺，之后新派任务才换规则。在「仓内回放」点 A / B 比较同一时刻，再拖到更晚的位置点「以此刻分叉」。
2. **哪一单付出了代价？** 恢复默认后，在「对照复盘」点 W035。按原策略 17:10 交付，换策略后分流到 P3，18:10 才交付，比承诺晚 35 秒。点「回看派单」查看每次派单的电量、路程和排队估计。
3. **下一班要不要提前切换？** 在「多班验证」先运行 8 班，点 77，A、B 都出现 44 步连续等路。返回后点「选时与复验」。校准结果选择开班切换，但留出的 82 号班次里，W001 加急单晚了 10 秒。因此候选未通过。

以上均为程序生成的压力案例。秒数按模型时钟折算，不能外推真实仓库收益。

## 本地运行

使用 Node.js 22 或更新版本，无需安装第三方包。静态网页需要 HTTP 服务。

```sh
git clone https://github.com/Lihuad421/aisletide.git
cd aisletide
node --test
node serve.js
```

打开 http://127.0.0.1:7452/ 。默认只保留当前页面内存，刷新前请在「数据」导出。自定义 CSV 用来做同一班对照，批量生成只支持具有可重建设定的订单。

```sh
node cli.js compare
node cli.js bench --runs 8
node cli.js sample --scenario cut --fleet 7 --jobs 55
node cli.js orders --seed 73
node cli.js trace --side trial --at 100
node cli.js report --input shift.json
node cli.js verify --input aisletide-report.json
node cli.js timing
node cli.js verify --input aisletide-plan.json
```

`shift.json` 可由 `sample` 的标准输出保存，或在网页导出班次后使用实际文件名。`report` 和 `timing` 输出 UTF-8 JSON，`orders` 和 `trace` 输出 CSV。Windows PowerShell 5.1 的重定向可能改变编码，跨平台保存可使用 Node。

```sh
node -e "require('node:fs').writeFileSync('shift.json',require('node:child_process').execFileSync(process.execPath,['cli.js','sample']))"
```

## 固定演练的对账数据

默认种子 73，6 台车、42 单、每台 158 格电量。420 步共 35 分钟，A 始终先到先派，B 自第 100 步起弹性分流。

| 班末账本 | A | B |
|---|---:|---:|
| 已交付 | 41 | 42 |
| 准时交付 | 21 | 30 |
| 加急失约 | 4 | 2 |
| 累计逾期，单步 | 771 | 400 |
| 行驶，格 | 2,087 | 2,004 |
| 补能，车步 | 137 | 149 |
| 改变首选复核台 | 0 | 17 |

准时净增 9 笔由 10 笔挽回和 1 笔新增失约构成。尚未交付的订单只算到班末，实际逾期可能更长。多班方案会同时检查单笔加急承诺和整班指标。

## 模块与边界

- `manifest.js`、`floor.js` 定义输入、路网及带故障的最短距离。
- `dispatch.js`、`movement.js`、`engine.js` 分别负责派单、路权协商和每步状态转换。
- `postmortem.js` 单独审查轨迹。`experiments.js` 做配对比较和留出复验，网页放到 Worker 中计算。
- `console.js`、`map.js` 和 `panels.js` 负责交互、可缩放地图、热区和订单复盘。
- `engine.test.js`、`cli.test.js` 覆盖小规模穷举对照、已派承诺、故障组合、低电量、篡改和复验失败。

本仓库从业务问题、地图和合成场景开始，借助 AI 独立编写代码与文档。精确匹配、图搜索等已有方法的来源见[模型说明](MODEL.md#方法背景)。欢迎提交可以重放的最小失败清单。请使用合成编号，勿提交客户、地址或设备信息。

**用途限定**　固定平面和离散运动用于离线比较。系统不保证无死锁，未覆盖制动、人体避障、测距误差或真实设备接口，不能用于现场安全决策。
