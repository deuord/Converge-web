# Converge-web

Converge 对话基座的前端：React 18 + TypeScript + Vite 5。提供流式对话（SSE）、会话列表/历史、模型选择。后端在相邻的 [`Converge`](../Converge) 目录。

## 前置条件

- Node.js（项目在 v24 下验证过）与 npm
- 后端 Converge 已启动在 `http://localhost:8000`（见后端 README）

## 快速开始

```bash
# 1. 进入项目目录
cd Converge-web

# 2. 安装依赖
npm install

# 3. 启动开发服务器
npm run dev
```

打开 http://127.0.0.1:5173 。前端通过 Vite 代理把 `/api` 请求转发到后端 `http://127.0.0.1:8000`（配置在 `vite.config.ts`），所以浏览器里只访问 5173，不需要关心后端地址。

> 代理目标必须写 `127.0.0.1` 而不是 `localhost`：本机 `localhost` 先解析到 IPv6 `::1`，而 `::1:8000` 被另一个 Caddy 占用（返回空 body），会让前端误报"后端不可达"；uvicorn 实际只监听 `127.0.0.1:8000`。

> 本机若遇到 `.npm` 权限问题（`EACCES`/`EPERM`），执行 `sudo chown -R $(whoami) ~/.npm` 修复一次即可。

## 其他命令

```bash
npm run build     # 类型检查（tsc --noEmit）+ 生产构建，产物在 dist/
npm run preview   # 本地预览生产构建
npm test          # 运行 vitest 测试
```

## 目录结构

```
src/
  api/
    client.ts     # 封装所有后端调用：流式对话、断点续跑、健康检查、会话 CRUD
    types.ts      # 与后端契约对应的类型（Envelope / SSE 事件 / 断点请求 / 会话与消息）
  hooks/
    useChatStream.ts  # 对话状态机：普通流与断点续跑共用事件处理，断点回答走 resume
  components/     # UI 组件（会话列表、消息气泡、任务面板断点回答控件等）
  App.tsx         # 应用入口，组装各组件与状态
tests/            # vitest 测试
docs/             # 设计文档
```

## 与后端的契约

所有接口以 `/api` 开头，由 Vite 代理转发到后端 8000 端口：

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/api/health` | 健康检查，取默认模型与模型列表 |
| POST | `/api/v1/chat` | 流式对话，返回 SSE 事件流 |
| POST | `/api/v1/chat/resume` | 断点续跑（confirm 同意/拒绝、ask_user 回答/跳过/取消），返回 SSE 事件流 |
| GET | `/api/v1/sessions` | 会话列表（分页） |
| GET | `/api/v1/sessions/{id}/messages` | 会话历史消息 |
| DELETE | `/api/v1/sessions/{id}` | 软删会话 |

SSE 事件：首帧 `session`（带 session_id），随后 `chunk`（正文增量）、`done`，异常时 `error`，工具调用阶段还有 `tool_call` / `confirm_request` / `ask_user`。类型定义与后端 `common/event.py` 一一对应。

## 断点交互（v2）

后端遇到非白名单命令或需要澄清时会存断点并结束本段流，前端收到 `confirm_request` / `ask_user` 事件后自动展开右侧任务面板并显示回答控件：

- **命令确认**：同意执行 / 拒绝（拒绝后 agent 会按拒绝结果调整）
- **澄清提问**：点选建议选项、自由输入回答、跳过、取消任务

回答通过 `POST /api/v1/chat/resume` 续跑，后续 `chunk` / `done` 追加到同一条气泡。**没有超时**：用户不回答就一直等，系统不替用户做决定（可靠性原则）。断线重连或切换会话时，若后端该会话有未答断点（会话列表的 `pending` 字段），前端会重建回答控件。

## 对话流展示（对齐主流 agent 交互）

工具调用采用 industry-standard 的 **disclosure（折叠条）** 模式（参考 [KendoReact LLM Kit ToolCall](https://www.telerik.com/kendo-react-ui/components/conversationalui/llm-kit/tool-call)、Cursor、Claude Code 的 transcript）：

- **工具步骤默认折叠成一行**：`标记 + 动作 + 摘要`（如 `▸ R 读取 SessionPanel.tsx`），点击 `›` 展开参数与结果，不抢占对话流空间
- **需要用户操作的才内联展开**：confirm 的同意/拒绝、ask_user 的选项与输入框直接在对话流里显示（对应 KendoReact 的 `awaitingApproval` 状态）
- ask_user 里点"其他…"会聚焦自由输入框；选项按钮与输入区在同一张卡上，视觉统一
- 右侧任务面板退化为纯事件流水记录，回答不再藏在里面

样式参数取自本机 DSH 实际源码（`dsh-client-ui-chat` 的 `ContextInjectionRow.module.css` / `ReasoningRow.module.css` / `TurnProcessNodeView.module.css`）：行高 24px、摘要 13px 灰字、标题与摘要间 2px 圆点分隔符、展开体缩进 22px、代码 11px/16px 且高度 cap 141px、对话项间距约 8–12px。历史消息里的工具结果按 `tool_call_id` 回填到对应调用卡，不再单独成一条卡（对齐 DSH 一次工具调用 = 一行 disclosure 的做法）。

此外移植了 [deepclear-ui](https://github.com/KUN-NNN/deepclear-ui)（本机 profile 已装 1.3.3，`client.js` + `docs/DESIGN.md`）的美化层到 `app.module.css` 末尾：阅读排版（`line-height:1.85` + `text-wrap:pretty`、标题 `letter-spacing:-0.015em` + `text-wrap:balance`）、引用块 accent 细线、行内 code 柔底、用户气泡鲸蓝柔光、品牌标题光晕、输入框毛玻璃 + 聚焦柔光环。全部映射到本项目 CSS 变量，深浅主题自动适配；只取纯样式，未引入插件的开关/SVG 点阵画布。

新会话首页有完整的 **deepclear mascot**：点阵女孩肖像（`MascotCanvas` + `src/data/girlGrid.ts`，104×73 十六进制点阵数据直接取自 deepclear-ui 的 `GIRL_GRID` 常量，逐点独立闪烁 + 显现动画）+ `deepseek / harness` 点阵字（radial-gradient + `background-clip:text`）+ 点阵背景场（`DotField` canvas：栅格、呼吸、鼠标蓝色涟漪）。输入框底部常驻点阵带与点阵字（`HIGH`，effort badge，取自 deepclear 的同名实现）。

**打字特效**（`CaretTrail`）：移植 deepclear-ui 的 `DcCaretTrail`——用隐藏镜像 div 测量 textarea 光标位置（textarea 的 Selection Range 测不到 rect），在光标同行走过的路径上印蓝色点阵、随时间淡出、裁剪在输入框内。真实打字时是跟着光标走的蓝色点迹；deepclear 原作主要面向 contenteditable，这里的镜像测量让它在 textarea 上也生效。全部尊重 `prefers-reduced-motion`。

左下角有一个通用**设置入口**（齿轮图标），点开是按分组组织的设置面板。DeepClear 美化作为其中一个分组，提供 5 个开关（阅读排版 / 代码配色 / 毛玻璃输入框 / 聚焦光环 / 气泡柔光），SVG 胶囊开关仿 deepclear 的精确几何。设置存 localStorage（`converge:appearance`），通过 `<html>` 上的 `dc-off-*` class 即时开关效果，仿 deepclear 自己的机制。面板结构是通用的（`useAppearanceSettings` 的 `SettingGroup[]` + `SettingsPanel.extraGroups`），以后加其他设置分组直接往里扩。

## 说明

模型选择是**每次发送时**随请求传给后端的（`ChatRequest.model`），不绑定在会话上——会话对象里没有 `model` 字段。
