# 合画 Hehua

**你画一半，我画一半。** 一个双人实时画画小游戏：和好友各画一张图的一半，互相看不见，时间一到合成一张，看看拼出来的是什么。

创建房间会得到一个 6 位验证码和邀请链接，好友输入验证码（或点开链接）就能配对，不用注册、不用登录。

**在线试玩：<https://hehua.onrender.com>**

> 网站部署在 Render 免费实例上，一段时间没人访问会休眠，第一次打开可能要等 30–60 秒，之后就正常了。

<p align="center">
  <img src="docs/screenshots/waiting.png" width="250" alt="等待好友加入：6 位验证码">
  <img src="docs/screenshots/drawing.png" width="250" alt="盲画中：只能看到自己那半边">
  <img src="docs/screenshots/reveal.png" width="250" alt="揭晓：两半合成一张">
</p>

> 玩法灵感来自 [halfandhalf.art](https://halfandhalf.art)。本项目是独立实现，代码和设计均为原创，与原站无关联。

[English](#english) · [快速开始](#快速开始) · [部署](#部署) · [工作原理](#工作原理)

## 功能

- **验证码配对**：创建房间得到 6 位数字验证码，好友输入即可加入；也可以一键分享邀请链接 `/join/123456`
- **两种玩法**：
  - 盲画：看不到对方那半边，只能看到“好友正在画”的提示，时间到一起揭晓
  - 同画：实时看到对方的每一笔
- **每局 25 / 45 / 60 / 90 / 120 秒**，两人都点“画好了”会提前揭晓
- **画画工具**：10 种颜色、3 种粗细、画笔、填充、橡皮、撤销、清空（桌面端支持快捷键：`B` 画笔、`F` 填充、`E` 橡皮、`1-3` 粗细、`Ctrl/⌘+Z` 撤销）
- **揭晓之后**：发表情、保存图片（带题目的 PNG）、系统分享、再来一局（双方交换左右）
- **断线重连**：手机切出去发微信再回来，会自动回到原来的房间和进度
- **6 个主题包，共 314 个中英双语题目**：萌宠动物、美食、日常生活、脑洞大开、打工人、节日，也可以选“全部混合”
- **组合题目**：修饰词分成形容词、状词（身份与状态）、动词三个包，再配上一个角色包随机拼成题目，比如“喷火的刘邦”“画家皮卡丘”。目前有“宝可梦”（全部 1028 只）和“楚汉人物”两个角色包，建房时可以勾选用哪几类修饰词
- **练习素材**：给小画家练习用的三个包：生物（鸟类、鱼类、昆虫、哺乳动物、爬行和两栖、海洋生物、恐龙等 155 种）、人体姿势（54 个）、场景（51 个）。配合同画模式和较长的时长，两个人可以一起画同一个对象
- **自己出题**：房主建房时每行写一个题目，每局随机抽一个，好友在开局前看不到题目列表
- 界面中英文切换
- **微信内置浏览器适配**：无法直接下载时，弹出图片供长按保存
- **零依赖**：服务端只用 Node.js 内置模块（自带一个精简的 WebSocket 实现），前端是原生 JS，不依赖任何外部 CDN，国内服务器部署也能正常加载
- **基础防护**：验证码错误次数限制（防爆破）、每连接消息限流、每局笔画数上限、严格的 CSP

## 快速开始

需要 Node.js 22 或更高版本。

```bash
git clone https://github.com/sq2820-code/Hehua.git
cd Hehua
npm start
```

打开 <http://localhost:3000>。想自己和自己玩：开两个浏览器窗口（或一个普通窗口一个无痕窗口），一个创建房间，另一个输入验证码。

同一局域网内的手机也可以访问 `http://<电脑的局域网 IP>:3000` 来测试。

## 部署

服务需要支持 **WebSocket 的长连接**，所以 Vercel / Netlify 这类纯静态或无服务器平台不适用。下面任意一种都可以：

### Docker

```bash
docker build -t hehua .
docker run -d -p 3000:3000 --name hehua hehua
```

### Render（有免费套餐）

仓库里带了 `render.yaml`。在 Render 控制台选 **New → Blueprint**，连接你的仓库即可。免费实例闲置 15 分钟后会休眠，第一次打开需要等几十秒。

Railway、Fly.io、Zeabur 等平台同理：启动命令 `node server/index.js`，监听平台提供的 `PORT` 环境变量。

### 自己的服务器 + nginx

```bash
PORT=3000 TRUST_PROXY=1 node server/index.js   # 建议用 pm2 或 systemd 守护
```

```nginx
server {
    server_name draw.example.com;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_read_timeout 120s;
    }
}
```

建议开启 HTTPS：系统分享、剪贴板等浏览器功能只在 HTTPS 下可用。在中国大陆使用域名部署需要先完成 ICP 备案。

### 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `TRUST_PROXY` | 未设置 | 在反向代理后面运行时设为 `1`，限流会按 `X-Forwarded-For` 里的真实 IP 计算 |

更多限制参数（房间数上限、限流阈值等）在 `server/rooms.js` 的 `DEFAULTS` 里。

## 工作原理

```
浏览器 A ──┐                       ┌── 浏览器 B
           │  WebSocket /ws (JSON) │
           └──── Node.js 服务端 ────┘
                 房间、计时、笔画都在内存里
```

- 每个人的半边画布固定为 600×1200 的内部分辨率，所有操作（笔画、填充、撤销、清空）都记录成“操作列表”。揭晓时服务端把两边的操作列表发给双方，各自在本地重放，所以两个屏幕上的成品完全一致。
- 盲画模式下，服务端**不会**把对方的笔画发给你，只会每 0.4 秒发一个“对方在画”的信号；同画模式下会实时转发。
- 计时由服务端负责，客户端只显示倒计时。时间到或双方都点了“画好了”，服务端广播揭晓。
- 加入或创建房间后，服务端会给每个玩家一个随机 token，存在浏览器的 `sessionStorage` 里。断线后用验证码 + token 恢复座位。离线超过 60 秒的玩家可以被新加入的人顶替，超过 10 分钟会被移出房间。

### 消息协议

客户端 → 服务端：

| `t` | 字段 | 说明 |
| --- | --- | --- |
| `create` | `duration`, `mode`, `pack`, `custom`, `mods` | 创建房间（`25/45/60/90/120`，`blind/live`，主题包或角色包 id / `mix` / `custom`；`custom` 为房主写的题目数组；`mods` 为角色包使用的修饰词类型 `adj/state/verb`） |
| `join` | `code` | 用验证码加入 |
| `resume` | `code`, `token` | 断线后恢复 |
| `op` | `op` | 一个绘画操作：`s` 开始笔画、`m` 追加点、`f` 填充、`u` 撤销、`x` 清空 |
| `done` | | 画好了 |
| `react` | `e` | 发表情 |
| `rematch` | | 再来一局 |
| `leave` | | 离开房间 |

服务端 → 客户端：`sync`（完整状态快照）、`op`（同画模式下对方的操作）、`pa`（对方在画）、`pdone`、`peer`（对方在线状态）、`react`、`prematch`、`error`。

## 项目结构

```
server/
  index.js      HTTP 静态文件服务 + WebSocket 升级
  ws.js         精简的 WebSocket 服务端实现（RFC 6455）
  rooms.js      房间、配对、回合、重连、限流
public/
  index.html    页面
  css/style.css
  js/app.js     界面状态、绘画输入、分享与保存
  js/canvas.js  绘画引擎（笔画、填充、合成图片）
  js/net.js     自动重连的 WebSocket 客户端
  js/i18n.js    中英文文案
  js/prompts.js 整句主题包（前后端共用）
  js/combos.js  修饰词包和角色包（组合题目）
  js/pokemon.js 全部宝可梦中英文名（由 scripts/update-pokemon.mjs 生成）
  js/practice.js 练习素材包：生物、人体姿势、场景
  js/config.js  前后端共用的常量
test/           协议测试（node --test）
```

## 开发与测试

```bash
npm run dev    # 修改服务端代码后自动重启
npm test       # 跑协议测试：配对、盲画、同画、揭晓、再来一局、断线重连、防越权路径等
```

## 参与贡献

欢迎提 Issue 和 PR。最简单的贡献方式是往 `public/js/prompts.js` 里加题目：每行一个 `['中文', 'English']`，题目越简单具体越好玩。想加一个新主题包，就在 `PACKS` 里追加一个对象（`id`、`zh`、`en`、`prompts`），建房界面会自动出现。

想加一个新的角色包（比如三国人物、西游记、你们班同学），在 `public/js/combos.js` 的 `NOUN_PACKS` 里追加一个对象，`nouns` 每行一个 `['中文名', 'English name']`。修饰词在同一个文件的 `MODIFIERS` 里：中文是直接接在名字前面的前缀（`'喷火的'`、`'画家'`），英文用 `{n}` 表示名字的位置（`'{n} breathing fire'`）。

宝可梦名单由 `scripts/update-pokemon.mjs` 从 [PokeAPI](https://github.com/PokeAPI/pokeapi) 数据生成，并对照 [Bulbapedia 的全国图鉴列表](https://bulbapedia.bulbagarden.net/wiki/List_of_Pok%C3%A9mon_by_National_Pok%C3%A9dex_number)核对。有新宝可梦公布时，更新 PokeAPI 数据重新生成即可；数据里还没有的，加到脚本的 `EXTRA` 里。

> 宝可梦相关名称是任天堂 / The Pokémon Company 的商标，本项目仅把名字用作画画题目，与其没有关联。

一些可以做的方向：随机匹配陌生人、二维码邀请、更多语言、观战、房间内的历史画廊、多实例部署（把房间状态放进 Redis）。

## 许可

[MIT](LICENSE)

---

## English

**Hehua (合画) — you draw half, I draw half.** A two-player real-time drawing game. Each friend draws one half of a card without seeing the other; when the timer ends, the halves are joined into one picture.

Create a room to get a 6-digit code and an invite link. Your friend enters the code (or opens the link) and the round starts. No sign-up.

**Play online: <https://hehua.onrender.com>** (free hosting: the first visit after a quiet spell can take 30–60 seconds to wake the server)

- **Pair by code** or share `/join/123456`
- **Blind mode** (hidden until the reveal) or **live mode** (see every stroke as it happens)
- 25 / 45 / 60 / 90 / 120-second rounds; the reveal comes early if both press Done
- Brush, fill, eraser, undo, clear, 10 colours, 3 sizes; keyboard shortcuts on desktop
- Emoji reactions, save or share the finished card as a PNG, rematch with sides swapped
- Reconnects automatically when a phone suspends the tab (e.g. while sharing the invite)
- 6 theme packs with 314 bilingual prompts (animals, food, everyday life, wild ideas, office life, holidays), or a mix of all
- Mix-and-match prompts: a random word (adjective, role/state or action) plus a character from a character pack, e.g. “Liu Bang breathing fire” or “Pikachu the painter”. Packs so far: Pokémon (all 1,028) and Chu–Han figures
- Practice packs for young artists: creatures (155 birds, fish, insects, mammals, reptiles, sea life and dinosaurs), poses (54) and scenes (51)
- Write your own prompts: the host enters one per line; the guest never sees the list ahead of time
- Chinese and English UI
- **Zero dependencies**: Node.js built-ins only (includes a small RFC 6455 WebSocket server); vanilla JS front end with no external CDNs

```bash
git clone https://github.com/sq2820-code/Hehua.git
cd Hehua
npm start          # http://localhost:3000 — needs Node 22+
npm test
```

Deploy anywhere that supports long-lived WebSocket connections: Docker (`docker build -t hehua . && docker run -p 3000:3000 hehua`), Render (Blueprint from `render.yaml`), Railway, Fly.io, or your own server behind nginx (see the config above). Set `TRUST_PROXY=1` behind a reverse proxy. Rooms live in memory, so run a single instance.

Inspired by [halfandhalf.art](https://halfandhalf.art); this is an independent implementation with original code and design, not affiliated with it. Licensed under [MIT](LICENSE).
