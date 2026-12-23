# 随时随地海斗

[在哔哩哔哩上玩](https://www.bilibili.com/toy/haido/index.html)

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
