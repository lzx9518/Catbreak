# 🐱 小猫课间 Cat Break

AI 思考的时候，桌面右下角的小猫给你一个 1 分钟的小任务：动一动、读几页书、复习一张卡片。
AI 一做完，小猫（和你的手机）立刻叫你回来，不让你刷手机刷到忘了回来。

支持 **Claude Code** 和 **Codex**（ChatGPT 桌面版里的 Codex、Codex 命令行）。

基于 [agent-paperclip](https://github.com/fredruss/agent-paperclip)（MIT 许可，原版说明见 `README.agent-paperclip.md`）改造。

## 它怎么工作

```
Claude Code hooks ─────────┐
                           ├─> ~/.cat-break/sessions.json ──> 小猫 App
Codex 的会话记录（只读） ──┘
  发出指令 → 思考中             AI 连续忙了 20 秒 → 弹出任务卡片（每轮一次）
  做完 / 需要你确认              → 小猫喊你回来 + 系统通知 + 手机推送
```

- 短任务（不到 20 秒）不打扰你。
- 任务卡片：
  - 🏃 **动一动**：后踢腿 20 下、深蹲 15 个……点「做完了」或「换一个」
  - 📖 **读几页**：一键打开微信读书 App
  - 🧠 **复习卡片**：点一下看答案，选「记得 / 忘了」，按间隔重复自动安排下次复习（1、2、4、8、16 天）
- 同一种任务不会连着出现两次；每天完成次数会显示在卡片底部。

## 安装（Mac）

需要：macOS（Apple 芯片或 Intel 都行）、已经在用 [Claude Code](https://claude.com/claude-code) 或 Codex。Windows 暂时不支持。

1. 到 [Releases](https://github.com/lzx9518/Catbreak/releases/latest) 下载 dmg：Apple 芯片（M1 及以后）选 `arm64`，老款 Intel Mac 选 `x64`。
2. 打开 dmg，把「小猫课间」拖进「应用程序」。
3. **第一次打开会被 macOS 拦下来**（这个 App 没有花钱做苹果签名，不是坏了）：
   - 双击打开 → 弹窗点「完成」/「取消」；
   - 打开「系统设置 → 隐私与安全性」，拉到底，点「小猫课间」旁边的「仍要打开」，再输一次密码。
   - 也可以在终端运行一行，效果一样：
     ```bash
     xattr -dr com.apple.quarantine "/Applications/小猫课间.app"
     ```
4. 小猫出来后会问「要让小猫接上 Claude Code 吗？」，点「接上」。它会在 `~/.claude/settings.json` 里加几条 hooks（原文件先备份成 `settings.json.backup-*`）。之后**新开**的 Claude Code 会话就能让小猫感知到 AI 的状态。
   - 当时点了「以后再说」也没关系：点菜单栏的 🐱 →「接上 Claude Code…」。
   - **Codex 不用设置**：电脑上有 `~/.codex` 文件夹，小猫启动时就会自动跟着看。小猫开着时才第一次装 Codex 的话，重开一次小猫。
5. 试一下：在 Claude Code 或 Codex 里让 AI 做件要花半分钟以上的事，20 秒后小猫会弹出小任务。
6. 想在手机上也收到「AI 做完啦」：右键小猫 →「设置任务…」→「📱 手机提醒」，按提示装 Bark（iPhone）或 ntfy（iPhone / 安卓）。

不想用了：菜单栏 🐱 →「断开 Claude Code」，再把 App 拖进废纸篓；设置和记录在 `~/.cat-break/`，可以一起删掉。

## Codex 是怎么接上的

Codex 会把每个会话写进 `~/.codex/sessions/`，小猫每秒看一眼有没有新内容，只读不改，内容也不会传到网上。

- 做完、出现需要你批准的命令时，小猫和手机会叫你；你自己中途停掉的，不叫。
- 记录里看不出一条命令要不要你点头，所以申请额外权限的命令 **10 秒**还没结果，才当作在等你确认。个别本来就慢的命令可能会误报。
- Codex 自己开的子任务做完不叫你，只看主任务。

## 启动 / 召唤小猫

- **双击「应用程序」里的「小猫课间」**（或 Spotlight 搜「小猫」）就能启动；小猫已经在运行时，再打开一次会把它叫回屏幕上（包括「暂时藏起」的时候）。
- 想开机自动出现：系统设置 → 通用 → 登录项 → 点「+」，选「应用程序」里的「小猫课间」。
- 退出：右键小猫或点菜单栏 🐱 →「退出小猫」。
- 命令行启动也可以：`./start.sh`

从源码运行（开发用）需要先装好依赖并接上 hooks：

```bash
npm install --ignore-scripts && (cd app && npm install)
node bin/cat-break.js setup
```

右键小猫（或点菜单栏的 🐱）可以：设置任务、手动来一个任务、**暂时藏起小猫**、换形象、开关提示音（默认关）、退出。按住小猫可以拖动位置；**轻点一下**它会蹦一下、扭一扭或冒爱心，换上开心的表情，还会说句话。

- **读书不挡字**：点「打开微信读书」后小猫自动藏起来。你离开微信读书（切回别的程序）、或 AI 做完时，它会再出来问你读完没有；最多藏 15 分钟。
- **全屏也能叫你**：小猫浮在全屏 App 上面，AI 做完时你在全屏读书、看视频也能看到它，同时会弹一条静音的系统通知。
- **暂时藏起小猫**：开会、录屏时用。藏着的时候不弹任务卡片，只在 AI 做完时出来叫你一下；菜单栏图标会变成 🐱💤。

## 换成自己的形象

右键小猫 →「换形象」→「用自己的图片…」，选一张图片就行（PNG、JPG、GIF、WebP，GIF 会动）。透明背景的 PNG 效果最好。

想让不同状态长得不一样：多选几张，或者选一个文件夹，按状态给图片起名：

| 文件名 | 什么时候出现 |
|---|---|
| `idle` / `平时` | 平时待着 |
| `thinking` / `思考` | AI 在思考 |
| `working` / `干活` | AI 在改代码、跑命令 |
| `done` / `做完` | AI 做完、你戳它的时候 |
| `waiting` / `等你` | AI 在等你确认 |

没给的状态会借用最接近的那张。图片会复制到 `~/.cat-break/custom-pet/`，原图删了也不影响。换回小猫：「换形象」里选「小猫」。

## 设置界面

右键小猫 → **设置任务…**，可以：

- 改「AI 思考多少秒后弹任务」
- 拖滑块调每类任务的比例，拖到 0 就关掉这一类
- 点 ▾ 编辑每一类的内容清单，还可以填「卡片上的按钮打开」哪个 App 或网址
- 点「＋ 添加任务类型」加新的一类，比如 💧 喝水、🧘 冥想、🔤 背单词（打开某个 App）
- 添加 / 删除复习卡片，看每张卡下次什么时候复习
- 点「现在来一个试试」马上弹一张看看效果

右键菜单里的 **现在来一个任务** 也能随时手动要一个。

### 统计

设置窗口顶部切到「📊 统计」（或右键小猫 →「今日统计」）可以看到：今天完成几次、连续打卡几天、最近 7 天每天的次数（鼠标移到柱子上看具体数字）、按类型的次数，以及今天具体做了哪些任务、几点做的。复习卡片会标出「记得 / 忘了」。点「跳过」的不算完成。数据来自 `~/.cat-break/log.jsonl`。

## 设置文件：`~/.cat-break/config.json`

设置界面改的就是这个文件，也可以直接手动改，保存即生效，不用重启。

| 字段 | 说明 |
|---|---|
| `thinkSeconds` | AI 忙多少秒后弹任务，默认 20 |
| `categories` | 任务类型列表。每个类型有 `name`（名字）、`emoji`（图标）、`weight`（比例 0–10，0 就不出现）、`items`（内容清单，每次随机挑一条），可选 `open.target`（卡片按钮要打开的 App 名字或网址）。`kind: "cards"` 那一类是复习卡片 |
| `push` | 手机推送，见下 |
| `agentAppBundleId` | Claude Code 叫你时，「回去看看」打开哪个 App，默认 Claude 桌面版；用终端可以改成 `com.apple.Terminal` |
| `codexAppBundleId` | Codex 叫你时打开哪个 App，默认 ChatGPT 桌面版（`com.openai.codex`）；用命令行版可以改成 `com.apple.Terminal` |

### 手机推送（推荐打开）

刷手机的时候看不到电脑弹窗，所以 AI 做完时要推一条到手机上。

**最简单：右键小猫 →「设置任务…」→「📱 手机提醒」**，选 Bark 或 ntfy，按提示填好，点「发一条试试」确认手机收到，再点「保存」。

也可以直接改配置文件，二选一：

- **iPhone 用 Bark**：App Store 装 Bark，复制 App 里显示的 key：
  ```json
  "push": { "provider": "bark", "barkKey": "你的key" }
  ```
- **安卓 / iPhone 用 ntfy**：装 ntfy App，订阅一个别人猜不到的主题名，比如 `cat-break-8f3k2`：
  ```json
  "push": { "provider": "ntfy", "ntfyTopic": "cat-break-8f3k2" }
  ```

## 复习卡片：`~/.cat-break/cards.json`

```json
{
  "cards": [
    { "id": "w1", "front": "serendipity", "back": "意外发现美好事物的运气", "box": 1, "due": 0 }
  ]
}
```

新卡片 `box` 填 1、`due` 填 0（马上可以复习）。可以直接让 Claude 帮你加，比如：

> 把我今天学的这几个知识点做成复习卡片，追加到 ~/.cat-break/cards.json，格式照着文件里已有的来，新卡片 box=1、due=0。

## 每日课程复习卡片（以两门课为例：COURSE-A / COURSE-B）

Claude 的定时任务「每日考前复习卡片」每天早上 8 点多运行一次（Claude App 开着时运行；没开的话下次打开时补跑）：

- 按 `~/.cat-break/study/syllabus.json` 里的讲次顺序，从 `progress.json` 记的位置接着往下读 Lecture PPT 和讲稿，每门课出 3–5 分钟的量：3–5 张复习卡 + 2 道选择题，每张卡注明出处（如 `L3 · p.12-18`）。
- 内容只以 PPT 和讲稿为准；已经在卡片库里的知识点不再重复出。
- 卡片写进 `~/.cat-break/inbox/`，小猫自动导入（重复的跳过），然后由「📘 COURSE-A」「📗 COURSE-B」两个任务类型按讲次顺序抽出来复习；记得 / 忘了照样走间隔复习。
- **按考试日期自动排进度**：`progress.json` 里每门课有 `examDate`（考试日）和 `coverBy`（新内容最晚讲完的日子）。每天的量 = 剩余页数 ÷ 剩余天数，漏了一天会自动摊到后面；讲完以后到考试前是「复习模式」，只出跨讲次的综合选择题，优先考你忘过的知识点。
  - 例：某门课第 30 天考试，就设成第 27 天前讲完，第 28–29 天复习
- 复习完一张卡片可以点「再来一张」连续复习同一门课。
- 想调整进度（比如从第 5 讲开始），改 `~/.cat-break/study/progress.json` 里的 `lecture` 和 `nextPage` 就行。

## 卸载 hooks

装的是 dmg 版：菜单栏 🐱 →「断开 Claude Code」。从源码运行的：

```bash
node scripts/preuninstall.js
```

会从 `~/.claude/settings.json` 里删掉小猫的 hooks（安装时的原始设置备份在 `~/.claude/settings.json.backup-*`）。

## 自己打包 dmg

```bash
npm install --ignore-scripts && (cd app && npm install)
npm run build:scripts && cd app && npm run build && npx electron-builder --mac
```

产物在 `app/dist/`：`CatBreak-<版本>-arm64.dmg` 和 `CatBreak-<版本>-x64.dmg`。没有苹果开发者账号，所以只做了 ad-hoc 签名，第一次打开要按上面第 3 步放行。

## 下一版

- 💬 简短英语聊天卡片
- 1 分钟后还没回到电脑，再推一次手机
