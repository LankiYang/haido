# 随时随地海斗

[在哔哩哔哩上玩](https://www.bilibili.com/toy/haido/index.html)

[部署与运维指南](DEPLOYMENT.md)

一款方块风格的单线对战游戏。首发 20 名英雄，支持键鼠与触屏。单机可选 3v3 和 5v5，另附本地联机房间服务。仓库版本可能领先于线上版本。

## 本地启动

使用 Node.js 24 和 npm，在仓库根目录运行以下命令。

```sh
npm ci
npm start
```

浏览器打开 [本地游戏](http://127.0.0.1:5208/toy/haido/)，选择游客进入。平台授权和排行榜依赖哔哩哔哩 Toy 环境。

| 命令 | 用途 |
| --- | --- |
| `npm test` | TypeScript 检查与对战逻辑测试 |
| `npm run build` | 生成静态站点 `game/blocks/toy/client/` 和压缩包 `game/blocks/toy/haido.zip` |
| `npm run pvp` | 启动本地房间服务，访问 http://127.0.0.1:5210/toy/haido/ |
| `npm run online` | 启动本地客户端并连接宁波公网房间，访问 http://127.0.0.1:15219/toy/haido/ |
| `npm run build:online` | 构建含公网房间入口的 Toy 包，保留 3v3 和 5v5 单机模式 |
| `npm run kiting` | 在已安装的 Microsoft Edge 中逐个测试 20 名英雄的触屏普攻和跑步切换 |

## 目录

- `game/engine` 管理对战模拟、兵线、人机、装备和英雄技能。
- `game/render/toy` 提供客户端、动画过渡、触屏操作、平台接入和单机 Worker。
- `game/pvp` 与 `tools/server` 提供房间服务、状态同步和对战数据。
- `game/tools/toy` 包含构建、渲染适配和浏览器测试。
- `game/vendor` 保存运行所需的预处理素材、渲染组件和资源索引。构建时无需另外下载原始模型和地图。
- `game/test` 包含自动化测试。

## 数据与素材

英雄基础属性参考 [Riot Data Dragon](https://developer.riotgames.com/docs/lol#data-dragon) 16.24.1 和版本补丁。兵线、装备、强化卡及地图采用本游戏规则。第三方素材和组件的权利归各自权利人所有。本仓库未授予额外的素材使用许可。

## 联机房间

房主可以在任一队伍添加或移除人机。手选席位和真人一起计入容量，开局时再补齐空位。真人后选了与人机相同的英雄时，只有冲突的人机会重新选取英雄。房主退出后，权限按加入顺序交给下一名真人。

- `game/pvp/lineup.ts` 定义房间配置、组队和补位规则。新增地图可提供独立的 Arena 配置，地图资源、导航和战斗场景仍须分别接入。
- `game/engine/roster.ts` 管理英雄池和人机可用范围。增加可独立行动的英雄时，房间从首发池自动获取候选英雄。
- `game/pvp/match.ts` 管理权限、席位、开局和重连。人机没有网络连接，加载和重连只跟踪真人。
- `game/shared/party.ts` 定义大厅与房间消息。客户端按服务器给出的队伍容量和规则渲染。
- `npm run test:party` 使用本地服务和两个 Edge 浏览器上下文验证房主操作、跨端同步和重连。

## 宣传片

[下载《随时随地海斗》宣传片](https://github.com/LankiYang/haido/releases/download/promo-1/Haido-Promo.mp4) · [横版封面](media/Haido-Bilibili.jpg) · [适合居中裁切为 4:3 的封面](media/Haido-Safe.png)
