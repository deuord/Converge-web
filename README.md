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

打开 http://localhost:5173 。前端通过 Vite 代理把 `/api` 请求转发到后端 `http://localhost:8000`（配置在 `vite.config.ts`），所以浏览器里只访问 5173，不需要关心后端地址。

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

## 说明

模型选择是**每次发送时**随请求传给后端的（`ChatRequest.model`），不绑定在会话上——会话对象里没有 `model` 字段。
