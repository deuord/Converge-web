import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createSession, deleteSession, fetchSessionUsage, listMessages, listSessionFiles,
  listSessions, resumeChat, streamChat, uploadSessionFile,
  setSessionPermission as patchSessionPermission,
} from '../api/client';
import type {
  AskUserEvent,
  ConfirmRequestEvent,
  HistoryMessage,
  PermissionMode,
  ResumeRequest,
  ServerEvent,
  SessionFile,
  SessionSummary,
  SessionUsage,
  TaskEvent,
} from '../api/types';

export type Breakpoint = ConfirmRequestEvent | AskUserEvent;

/** 对话时间线的一项。工具调用与断点内联在对话流里,
 *  让"说话 → 读文件/执行命令 → 再说话 → 提问"的完整流程可见。 */
export interface ChatMessage {
  id: string;
  /** user/assistant 是普通气泡;tool 是工具步骤卡;breakpoint 是待回答的确认/提问卡 */
  role: 'user' | 'assistant' | 'tool' | 'breakpoint';
  content: string;
  status: 'streaming' | 'done' | 'error';
  errorMessage?: string;
  /** assistant 的思考过程(reasoning_content)。与 content 分开存,单独折叠显示。 */
  reasoning?: string;
  // tool 专用
  toolName?: string;
  toolArgs?: Record<string, unknown>;
  /** 模型给的 tool_call id:write/edit 工具卡据此取这次调用的 diff */
  toolCallId?: string;
  // breakpoint 专用
  breakpoint?: Breakpoint;
  /** 断点是否已回答(回答后卡片变为"已回答/已跳过"态,不再显示控件) */
  resolved?: boolean;
}

/** 后端 session.pending(JSONB)→ 前端断点对象,用于断线重连后恢复回答控件。 */
function pendingToBreakpoint(pending: Record<string, unknown> | null): Breakpoint | null {
  if (!pending || (pending.kind !== 'confirm' && pending.kind !== 'ask_user')) return null;
  const args = (pending.args ?? {}) as Record<string, unknown>;
  const base = { step: Number(pending.step ?? 0), tool_call_id: String(pending.tool_call_id ?? '') };
  if (pending.kind === 'confirm') {
    return {
      type: 'confirm_request', ...base,
      cmd: String(args.cmd ?? ''), cwd: String(args.cwd ?? '.'),
      // 摘要在落断点时就算好并存进 pending,重连后仍是同一句人话
      summary: String(pending.summary ?? ''),
    };
  }
  return {
    type: 'ask_user', ...base,
    question: String(args.question ?? ''),
    options: (args.options as string[] | undefined) ?? null,
  };
}

/** 历史消息 → 对话时间线:
 *  user/assistant 为气泡;assistant 的 tool_calls 各生成一张折叠卡,
 *  后继 role=tool 结果按 tool_call_id **回填到对应调用卡**(不再单独一张"工具结果"卡,
 *  对齐 DSH:一次工具调用=一行 disclosure,展开才看参数与结果)。 */
function toChatMessages(rows: HistoryMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  // tool_call_id → 工具卡在 out 里的下标,用于回填结果
  const callIndex = new Map<string, number>();
  for (const m of rows) {
    if (m.role === 'user' || m.role === 'assistant') {
      out.push({
        id: `h${m.seq}`, role: m.role, content: m.content ?? '', status: 'done',
        reasoning: m.role === 'assistant' ? (m.reasoning_content ?? undefined) : undefined,
      });
      if (m.role === 'assistant' && m.tool_calls) {
        for (const c of m.tool_calls as Array<{ id?: string; name?: string; arguments?: unknown }>) {
          const cid = String(c.id ?? `auto-${m.seq}-${Math.random()}`);
          callIndex.set(cid, out.length);
          out.push({
            id: `h${m.seq}-tc-${cid}`, role: 'tool', toolName: c.name ?? '工具',
            toolArgs: (c.arguments ?? {}) as Record<string, unknown>,
            toolCallId: cid, content: '', status: 'done',
          });
        }
      }
    } else if (m.role === 'tool') {
      const idx = m.tool_call_id ? callIndex.get(m.tool_call_id) : undefined;
      if (idx !== undefined) {
        // 回填到调用卡的展开区,不新增卡片
        out[idx] = { ...out[idx], content: m.content ?? '' };
      } else {
        // 找不到对应调用(断线补的占位/历史残缺):兜底一张卡,别丢结果
        out.push({
          id: `h${m.seq}-tool`, role: 'tool', toolName: '工具结果',
          content: m.content ?? '', status: 'done',
        });
      }
    }
  }
  return out;
}

export function useChatStream() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [taskEvents, setTaskEvents] = useState<TaskEvent[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  // 输入框下方状态条:本会话累计用量(轮次/步数/token/缓存命中/上下文占用)
  const [usage, setUsage] = useState<SessionUsage | null>(null);
  // 权限档位:会话级设置,新会话默认「工作区可写」
  const [permission, setPermissionState] = useState<PermissionMode>('workspace');
  // 当前待回答断点(与对话流里最后一张未 resolved 的 breakpoint 卡对应)
  const [pendingBreakpoint, setPendingBreakpoint] = useState<Breakpoint | null>(null);
  // 会话工作区里的真实文件(上传 + AI 生成)与待发送的附件 chip
  const [files, setFiles] = useState<SessionFile[]>([]);
  const [filesTruncated, setFilesTruncated] = useState(false);
  const [filesLoading, setFilesLoading] = useState(false);
  const [attachments, setAttachments] = useState<SessionFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const uploadingRef = useRef(false);
  const pendingRef = useRef<Breakpoint | null>(null);
  const setBreakpoint = useCallback((bp: Breakpoint | null) => {
    pendingRef.current = bp;
    setPendingBreakpoint(bp);
  }, []);
  const abortRef = useRef<AbortController | null>(null);
  const idRef = useRef(0);
  const lastReqRef = useRef<{ content: string; model?: string; permission: PermissionMode } | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  useEffect(() => { sessionIdRef.current = sessionId; }, [sessionId]);

  const nextId = () => `m${++idRef.current}`;


  const refreshSessions = useCallback(async () => {
    try { setSessions(await listSessions()); }
    catch (err) { console.warn('listSessions failed:', err); }
  }, []);
  useEffect(() => { void refreshSessions(); }, [refreshSessions]);

  /** 拉当前会话工作区文件列表;切会话/上传完成/工具执行后调用。迟到响应按 sessionId 丢弃 */
  const refreshFiles = useCallback(async (sidArg?: string | null) => {
    const sid = sidArg ?? sessionIdRef.current;
    if (!sid) { setFiles([]); setFilesTruncated(false); return; }
    setFilesLoading(true);
    try {
      const data = await listSessionFiles(sid);
      if (sid !== sessionIdRef.current) return;
      setFiles(data.items);
      setFilesTruncated(data.truncated);
    } catch (err) {
      console.warn('listSessionFiles failed:', err);
    } finally {
      if (sid === sessionIdRef.current) setFilesLoading(false);
    }
  }, []);

  /** 还没有会话时先建一个(上传文件需要落到会话工作区);已有则直接用 */
  const ensureSession = useCallback(async (): Promise<string> => {
    const existing = sessionIdRef.current;
    if (existing) return existing;
    const row = await createSession();
    sessionIdRef.current = row.session_id;
    setSessionId(row.session_id);
    setUsage(null);
    setSessions((prev) => [row, ...prev.filter((s) => s.session_id !== row.session_id)]);
    void refreshSessions();
    return row.session_id;
  }, [refreshSessions]);

  /** 依次上传选中的文件;每个成功都进文件列表并成为当前消息的附件 chip。
   *  单个失败不影响其余文件,错误汇总成一行提示;第一次上传前会先建会话。 */
  const uploadFiles = useCallback(async (picked: File[]) => {
    if (picked.length === 0 || uploadingRef.current) return;
    uploadingRef.current = true;
    setUploading(true);
    setUploadError(null);
    const errors: string[] = [];
    try {
      for (const file of picked) {
        try {
          const sid = await ensureSession();
          const row = await uploadSessionFile(sid, file);
          if (sid === sessionIdRef.current) {
            setFiles((prev) => [...prev.filter((f) => f.path !== row.path), row]
              .sort((a, b) => a.path.localeCompare(b.path)));
            setAttachments((prev) => (prev.some((f) => f.path === row.path) ? prev : [...prev, row]));
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push(`${file.name}: ${msg}`);
        }
      }
    } finally {
      uploadingRef.current = false;
      setUploading(false);
    }
    if (errors.length > 0) setUploadError(errors.join('；'));
    if (sessionIdRef.current) void refreshFiles();
    void refreshSessions();
  }, [ensureSession, refreshFiles, refreshSessions]);

  const removeAttachment = useCallback((path: string) => {
    setAttachments((prev) => prev.filter((f) => f.path !== path));
  }, []);

  /** 切权限档位:先本地生效(下拉立刻变),再 PATCH 落库。
   *  还没有会话时不发请求——档位会随第一次 chat 请求带过去,由后端建会话时写入。 */
  const setPermission = useCallback((mode: PermissionMode) => {
    setPermissionState(mode);
    const sid = sessionIdRef.current;
    setSessions((prev) =>
      prev.map((s) => (s.session_id === sid ? { ...s, permission_mode: mode } : s)));
    if (!sid) return;
    patchSessionPermission(sid, mode)
      .then((row) =>
        setSessions((prev) => prev.map((s) => (s.session_id === row.session_id ? row : s))))
      .catch((err) => {
        // 落库失败不阻断对话:下一次 chat 请求还会带上档位,这里只把列表拉回真实状态
        console.warn('setSessionPermission failed:', err);
        void refreshSessions();
      });
  }, [refreshSessions]);

  /** 拉一次会话用量;切会话/流结束时调用。迟到的响应按 sessionId 丢弃,防止串号 */
  const loadUsage = useCallback(async (sid: string) => {
    try {
      const data = await fetchSessionUsage(sid);
      if (sid === sessionIdRef.current) setUsage(data);
    } catch (err) {
      // 用量条是旁路展示,失败不能影响对话:静默降级为不显示
      console.warn('fetchSessionUsage failed:', err);
    }
  }, []);

  /**
   * 消费一条 SSE 流(普通 chat 或断点 resume),事件落到对话时间线。
   * - chunk:追加到指定 assistant 气泡
   * - tool_call:插入一张工具步骤卡
   * - confirm/ask_user:插入一张断点卡,并设为待回答
   */
  const consumeStream = useCallback(
    async (
      launch: (onEvent: (ev: ServerEvent) => void, signal: AbortSignal) => Promise<void>,
      assistantId: string,
      controller: AbortController,
    ) => {
      const patchAssistant = (fn: (m: ChatMessage) => ChatMessage) =>
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? fn(m) : m)));

      const onEvent = (ev: ServerEvent) => {
        switch (ev.type) {
          case 'session':
            // 同步写 ref:done 事件紧随其后落 usage,等 useEffect 会差一拍
            sessionIdRef.current = ev.session_id;
            setSessionId(ev.session_id);
            void refreshSessions();
            void refreshFiles(ev.session_id);
            break;
          case 'chunk':
            patchAssistant((m) => ({ ...m, content: m.content + ev.content }));
            break;
          case 'reasoning':
            // 思考过程单独累加:绝不拼进 content(正文)
            patchAssistant((m) => ({ ...m, reasoning: (m.reasoning ?? '') + ev.content }));
            break;
          case 'done':
            patchAssistant((m) => ({ ...m, status: 'done' }));
            setBreakpoint(null);
            void refreshSessions();
            if (sessionIdRef.current) void loadUsage(sessionIdRef.current);
            void refreshFiles();
            break;
          case 'error':
            patchAssistant((m) => ({ ...m, status: 'error', errorMessage: ev.message }));
            if (ev.code === 404) {
              sessionIdRef.current = null;
              setSessionId(null);
              setFiles([]);
              setFilesTruncated(false);
              setAttachments([]);
              void refreshSessions();
            }
            break;
          case 'tool_call':
            // plan 的 tool_call 只是配对用的「计划已记录」,紧接着的 plan 事件才是真内容;
            // 跳过它,避免时间线上出现两张卡。
            if (ev.name === 'plan') break;
            // 工具已执行完,结果随事件到达:插入步骤卡
            setMessages((prev) => [...prev, {
              id: nextId(), role: 'tool', toolName: ev.name, toolArgs: ev.args,
              toolCallId: ev.tool_call_id, content: ev.result, status: 'done',
            }]);
            setTaskEvents((prev) => [...prev, ev]);
            // 写/导出/转换类工具可能刚产出文件:刷新"我的文件"与工具卡下载入口
            void refreshFiles();
            break;
          case 'plan':
            setMessages((prev) => [...prev, {
              id: nextId(), role: 'tool', toolName: 'plan',
              toolArgs: { steps: ev.steps }, content: '', status: 'done',
            }]);
            break;
          case 'confirm_request':
          case 'ask_user':
            // 断点卡内联进对话流
            setMessages((prev) => [...prev, {
              id: nextId(), role: 'breakpoint', breakpoint: ev, content: '', status: 'done',
            }]);
            setTaskEvents((prev) => [...prev, ev]);
            setBreakpoint(ev);
            break;
        }
      };

      try {
        await launch(onEvent, controller.signal);
        // 流结束但没 done 且停在断点:保持气泡 streaming,等用户回答后续跑
        setMessages((prev) => prev.map((m) =>
          m.id === assistantId && m.status === 'streaming' && !pendingRef.current
            ? { ...m, status: 'done' } : m));
      } catch (err) {
        if (controller.signal.aborted) {
          // 用户点了「停止」:这不是网络错误,但气泡必须从 streaming 收尾,
          // 否则那个「生成中」的呼吸动画会一直转下去。
          // 后端在断流后会给未执行的 tool_call 补占位,下次读历史即对齐。
          patchAssistant((m) => ({ ...m, status: 'done' }));
        } else {
          const message = err instanceof Error ? err.message : String(err);
          patchAssistant((m) => ({ ...m, status: 'error', errorMessage: `网络错误: ${message}` }));
        }
      } finally {
        setStreaming(false);
        abortRef.current = null;
        // done 之外(中断/报错/断点续跑)也收一次尾:账本里已经落下的 token 不能漏显示
        if (sessionIdRef.current) {
          void loadUsage(sessionIdRef.current);
          void refreshFiles();
        }
      }
    },
    [refreshSessions, setBreakpoint, loadUsage, refreshFiles],
  );

  const startStream = useCallback(
    async (content: string, model: string | undefined, permission: PermissionMode) => {
      const controller = new AbortController();
      abortRef.current = controller;
      setStreaming(true);
      setBreakpoint(null);
      const assistantId = nextId();
      setMessages((prev) => [
        ...prev,
        { id: assistantId, role: 'assistant', content: '', status: 'streaming' },
      ]);
      await consumeStream(
        (onEvent, signal) => streamChat(
          { content, session_id: sessionIdRef.current ?? undefined, model, permission_mode: permission },
          onEvent,
          signal,
        ),
        assistantId, controller,
      );
    },
    [consumeStream, setBreakpoint],
  );

  /** 回答断点:发 resume 请求,后续 chunk 进一条新的 assistant 气泡(时间线顺序自然)。 */
  const respondToBreakpoint = useCallback(
    async (req: Omit<ResumeRequest, 'session_id' | 'model'>) => {
      const bp = pendingRef.current;
      const sid = sessionIdRef.current;
      if (!bp || !sid) { console.warn('respondToBreakpoint: 没有待回答的断点或会话'); return; }
      const controller = new AbortController();
      abortRef.current = controller;
      setStreaming(true);
      // 把对话流里对应断点卡标记已回答(按 tool_call_id 找最后一张未 resolved 的)
      setMessages((prev) => prev.map((m) =>
        m.role === 'breakpoint' && m.breakpoint?.tool_call_id === bp.tool_call_id && !m.resolved
          ? { ...m, resolved: true } : m));
      setBreakpoint(null);
      // 续跑输出作为新气泡,出现在断点卡下方
      const assistantId = nextId();
      setMessages((prev) => [
        ...prev,
        { id: assistantId, role: 'assistant', content: '', status: 'streaming' },
      ]);
      await consumeStream(
        (onEvent, signal) => resumeChat({ ...req, session_id: sid, model: undefined }, onEvent, signal),
        assistantId, controller,
      );
    },
    [consumeStream, setBreakpoint],
  );

  const send = useCallback((content: string, model?: string, mode: PermissionMode = 'workspace') => {
    const text = content.trim();
    if (!text || streaming) return;
    // 附件已上传进当前会话工作区;把文件名随消息告诉模型,免得它不知道用户刚传了什么
    const hint = attachments.length > 0
      ? `\n\n（已上传到当前会话工作区的文件：${attachments.map((f) => f.path).join('、')}）`
      : '';
    const outgoing = text + hint;
    lastReqRef.current = { content: outgoing, model, permission: mode };
    setAttachments([]);
    setMessages((prev) => [...prev, { id: nextId(), role: 'user', content: outgoing, status: 'done' }]);
    void startStream(outgoing, model, mode);
  }, [streaming, startStream, attachments]);

  const retry = useCallback(() => {
    const lastReq = lastReqRef.current;
    if (!lastReq || streaming) return;
    setMessages((prev) => {
      const next = [...prev];
      while (next.length > 0 && next[next.length - 1].status === 'error') next.pop();
      return next;
    });
    void startStream(lastReq.content, lastReq.model, lastReq.permission);
  }, [streaming, startStream]);

  /**
   * 用户取消 = 三条终止条件之一(其余两条:模型不再请求工具、连续失败)。
   * 只掐 SSE 连接:后端生成器被 aclose 后走 finally,给未执行的 tool_call 补占位,
   * 已落库的回答/工具结果都保留,所以「停止」不会把半截历史写坏。
   */
  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const resetLocal = useCallback(() => {
    abortRef.current?.abort();
    sessionIdRef.current = null;
    setMessages([]);
    setSessionId(null);
    setBreakpoint(null);
    setTaskEvents([]);
    setFiles([]);
    setFilesTruncated(false);
    setFilesLoading(false);
    setAttachments([]);
    setUploadError(null);
    setStreaming(false);
    setHistoryLoading(false);
    setUsage(null);
    setPermissionState('workspace'); // 新对话回到默认档,不继承上一个会话
  }, [setBreakpoint]);

  const newSession = useCallback(() => resetLocal(), [resetLocal]);

  const removeSession = useCallback((id: string) => {
    deleteSession(id)
      .then(() => { if (id === sessionIdRef.current) resetLocal(); })
      .catch((err) => console.warn('deleteSession failed:', err))
      .finally(() => void refreshSessions());
  }, [refreshSessions, resetLocal]);

  const selectSession = useCallback((id: string) => {
    if (id === sessionId) return;
    abortRef.current?.abort();
    setStreaming(false);
    setBreakpoint(null);
    setTaskEvents([]);
    sessionIdRef.current = id;
    setSessionId(id);
    setFiles([]);
    setFilesTruncated(false);
    setAttachments([]);
    setUploadError(null);
    void refreshFiles(id);
    setUsage(null); // 先清掉上一个会话的数字,别让新会话顶着旧账
    // 先按列表里已知的档位切(避免请求回来前下拉显示错档),列表没刷新到就用默认
    setPermissionState(sessions.find((s) => s.session_id === id)?.permission_mode ?? 'workspace');
    setHistoryLoading(true);
    void loadUsage(id);
    listMessages(id)
      .then((rows) => {
        if (id !== sessionIdRef.current) return;
        const items = toChatMessages(rows);
        setMessages(items);
        // 断线重连恢复:后端有未答断点,在对话流末尾重建断点卡
        const row = sessions.find((s) => s.session_id === id);
        const bp = pendingToBreakpoint(row?.pending ?? null);
        if (bp) {
          setMessages((prev) => [...prev, {
            id: nextId(), role: 'breakpoint', breakpoint: bp, content: '', status: 'done',
          }]);
          setBreakpoint(bp);
        }
      })
      .catch((err) => {
        console.warn('listMessages failed:', err);
        if (id === sessionIdRef.current) setMessages([]);
      })
      .finally(() => { if (id === sessionIdRef.current) setHistoryLoading(false); });
  }, [sessionId, sessions, setBreakpoint, loadUsage, refreshFiles]);

  useEffect(() => () => abortRef.current?.abort(), []);

  return {
    messages, sessionId, streaming, taskEvents, sessions, historyLoading, usage,
    permission, setPermission,
    pendingBreakpoint, respondToBreakpoint,
    files, filesTruncated, filesLoading, refreshFiles,
    attachments, uploading, uploadError, uploadFiles, removeAttachment,
    send, retry, stop, newSession, selectSession, removeSession,
  };
}
