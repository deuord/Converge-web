// SSE 事件契约:与后端 Converge/common/event.py 一一对应,
// 另含 router/chat.py 首帧 session 事件。

export interface SessionEvent {
  type: 'session';
  session_id: string;
}

export interface ChunkEvent {
  type: 'chunk';
  content: string;
}

/** 模型思考过程(reasoning_content)。与正文 chunk 分列,前端单独折叠展示,不进正文。 */
export interface ReasoningEvent {
  type: 'reasoning';
  content: string;
}

export interface DoneEvent {
  type: 'done';
}

export interface ErrorEvent {
  type: 'error';
  /** 统一错误码(见后端 common/response.py):404 会话不存在/已删除,502 LLM 调用失败,500 其他 */
  code: number;
  message: string;
}

// 以下三类事件后端 v2.x 才会推送,v1 只留类型与任务抽屉渲染位
export interface ToolCallEvent {
  type: 'tool_call';
  step: number;
  /** 模型给的 tool_call id:工具卡用它精确取该次 write/edit 的 diff */
  tool_call_id?: string;
  name: string;
  args: Record<string, unknown>;
  result: string;
}

export interface ConfirmRequestEvent {
  type: 'confirm_request';
  step: number;
  tool_call_id: string;
  cmd: string;
  cwd: string;
  /** 工具注册时提供的摘要(如「将移动 3 个文件」),前端优先显示;为空回退 cmd */
  summary: string;
}

export interface PlanEvent {
  type: 'plan';
  step: number;
  steps: string[];
}

export interface AskUserEvent {
  type: 'ask_user';
  step: number;
  tool_call_id: string;
  question: string;
  options: string[] | null;
  // 无超时字段:用户不回答就一直等,系统不替用户做决定(可靠性原则)
}

export type ServerEvent =
  | SessionEvent
  | ChunkEvent
  | ReasoningEvent
  | DoneEvent
  | ErrorEvent
  | ToolCallEvent
  | ConfirmRequestEvent
  | AskUserEvent
  | PlanEvent;

/** 工具类任务事件,收进右侧任务抽屉展示 */
export type TaskEvent = ToolCallEvent | ConfirmRequestEvent | AskUserEvent | PlanEvent;

/** 权限模式:四档互斥,对应后端 common/permission.py 的 PermissionMode。
 *  默认 workspace —— 能用但不失控;full 才放行工作区外路径。 */
export type PermissionMode = 'readonly' | 'workspace' | 'auto' | 'full';

export interface ChatRequest {
  content: string;
  session_id?: string;
  model?: string;
  /** 切档位;不传 = 不改会话当前设置(下次复用库里存的) */
  permission_mode?: PermissionMode;
}

/** 断点续跑请求(后端 ResumeRequest):confirm 二态 / ask_user 三态。
 *  无 timeout 态:用户不回答就一直等,系统不替用户做决定。 */
export interface ResumeRequest {
  session_id: string;
  tool_call_id: string;
  kind: 'confirm' | 'ask_user';
  approve?: boolean;              // confirm: true 执行 / false 拒绝
  status?: 'answered' | 'declined' | 'cancelled';  // ask_user 三态
  answer?: string;                // ask_user answered 用
  model?: string;
}

/** 后端统一返回 envelope(见 common/response.py):{code, message, data},code=200 成功 */
export interface Envelope<T> {
  code: number;
  message: string;
  data: T;
}

export interface HealthData {
  default: string;
  models: string[];
}

export type HealthResponse = Envelope<HealthData>;

/** 上下文占用:最近一次请求的输入 token / 模型窗口;window=null 时前端不显示百分比 */
export interface ContextUsage {
  tokens: number;
  window: number | null;
  ratio: number | null;
}

/** GET /api/v1/sessions/{id}/usage:会话累计用量(输入框下方状态条的数据源) */
export interface SessionUsage {
  session_id: string;
  /** 轮次:会话里 user 消息条数 */
  turns: number;
  /** 步数:llm_call 行数(一次提问可能多步 ReAct) */
  steps: number;
  prompt_tokens: number;
  completion_tokens: number;
  cached_tokens: number;
  total_tokens: number;
  /** 缓存命中率 = cached / prompt */
  cache_hit_rate: number;
  /** 输出 token ÷ 累计调用耗时(含首字);无耗时数据时 null */
  tokens_per_second: number | null;
  avg_latency_ms: number | null;
  context: ContextUsage;
}

/** GET /api/v1/sessions 列表项(后端 router/schema.py 的 SessionOut) */
export interface SessionSummary {
  session_id: string;
  /** 首轮用户消息截断生成;null = 还没聊过,前端兜底"新对话" */
  title: string | null;
  /** 回合断点,v1 不用 */
  pending: Record<string, unknown> | null;
  /** 本会话当前权限档位(切换会话时下拉要跟着变) */
  permission_mode: PermissionMode;
  created_at: string;
  updated_at: string;
}

/** 权限下拉的四档;顺序 = 从最保守到最放开 */
export const PERMISSION_OPTIONS: { value: PermissionMode; label: string }[] = [
  { value: 'readonly', label: '仅可查看' },
  { value: 'workspace', label: '工作区内修改' },
  { value: 'auto', label: '自主审查' },
  { value: 'full', label: '完全权限' },
];

/** GET /api/v1/sessions/{id}/messages 列表项(后端 router/schema.py 的 MessageOut) */
export interface HistoryMessage {
  seq: number;
  role: 'user' | 'assistant' | 'tool' | 'system';
  content: string | null;
  /** 思考过程。与 content 分列:只展示,不作为正文。 */
  reasoning_content?: string | null;
  /** 工具调用记录,v1 恒为 null */
  tool_calls: Record<string, unknown>[] | null;
  /** 关联的工具调用 id,v1 恒为 null */
  tool_call_id: string | null;
  created_at: string;
}

/** 分页 data 结构(见后端 common/pagination.page_data) */
export interface PageData<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

/** GET /api/v1/sessions/{id}/files 列表项:会话工作区里真实存在的文件 */
export interface SessionFile {
  /** 工作区相对路径(posix 风格,可能带子目录) */
  path: string;
  size: number;
  modified_at: string;
  /** uploaded = 用户上传;generated = AI 生成/写入 */
  source: 'uploaded' | 'generated';
  /** 是否有 write/edit 的 diff 快照(有才显示「查看改动」) */
  has_diff: boolean;
}

/** GET /api/v1/sessions/{id}/files:文件太多时只列前 N 个并标 truncated */
export interface SessionFileList {
  items: SessionFile[];
  truncated: boolean;
}

/** GET /api/v1/sessions/{id}/files/preview:md/txt/csv 文本预览 */
export interface FilePreview {
  path: string;
  content: string;
  truncated: boolean;
}

/** GET /api/v1/sessions/{id}/files/diff:一次 write/edit 的 unified diff 快照 */
export interface FileDiff {
  path: string;
  op: 'write' | 'edit';
  is_new: boolean;
  additions: number;
  deletions: number;
  diff: string;
  truncated: boolean;
  created_at: string;
  change_id: number;
  tool_call_id: string | null;
}
