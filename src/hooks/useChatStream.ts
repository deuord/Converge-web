import { useCallback, useEffect, useRef, useState } from 'react';
import { deleteSession, listMessages, listSessions, resumeChat, streamChat } from '../api/client';
import type {
  AskUserEvent,
  ConfirmRequestEvent,
  HistoryMessage,
  ResumeRequest,
  ServerEvent,
  SessionSummary,
  TaskEvent,
} from '../api/types';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** assistant 专用:streaming 流式中 / done 完成 / error 出错(保留已收内容) */
  status: 'streaming' | 'done' | 'error';
  errorMessage?: string;
}

/** 后端 session.pending(JSONB)→ 前端断点对象,用于断线重连后恢复回答控件。
 *  后端字段见 service/chat.py 的 _save_pending:kind/cmd 在 args 里。 */
function pendingToBreakpoint(
  pending: Record<string, unknown> | null,
): Breakpoint | null {
  if (!pending || (pending.kind !== 'confirm' && pending.kind !== 'ask_user')) return null;
  const args = (pending.args ?? {}) as Record<string, unknown>;
  const base = {
    step: Number(pending.step ?? 0),
    tool_call_id: String(pending.tool_call_id ?? ''),
  };
  if (pending.kind === 'confirm') {
    return {
      type: 'confirm_request',
      ...base,
      cmd: String(args.cmd ?? ''),
      cwd: String(args.cwd ?? '.'),
    };
  }
  return {
    type: 'ask_user',
    ...base,
    question: String(args.question ?? ''),
    options: (args.options as string[] | undefined) ?? null,
  };
}

/** 历史消息(v1 只有 user/assistant 纯文本)→ 聊天气泡;tool/system 角色 v2.x 再处理 */
function toChatMessages(rows: HistoryMessage[]): ChatMessage[] {
  return rows
    .filter((m): m is HistoryMessage & { role: 'user' | 'assistant' } =>
      m.role === 'user' || m.role === 'assistant')
    .map((m) => ({
      id: `h${m.seq}`,
      role: m.role,
      content: m.content ?? '',
      status: 'done' as const,
    }));
}

export type Breakpoint = ConfirmRequestEvent | AskUserEvent;

export function useChatStream() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [taskEvents, setTaskEvents] = useState<TaskEvent[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  // 当前待回答的断点(confirm/ask_user);null = 没有等待中的交互。
  const [pendingBreakpoint, setPendingBreakpoint] = useState<Breakpoint | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const idRef = useRef(0);
  const lastReqRef = useRef<{ content: string; model?: string } | null>(null);
  // assistantId:普通流和断点续跑共用一个气泡,resume 时据此找到同一条消息继续追加
  const assistantIdRef = useRef<string | null>(null);
  // 断点 ref 镜像:consumeStream 判断"流结束时是否停在断点",用 state 会读到旧值
  const pendingRef = useRef<Breakpoint | null>(null);
  const setBreakpoint = useCallback((bp: Breakpoint | null) => {
    pendingRef.current = bp;
    setPendingBreakpoint(bp);
  }, []);
  // sessionId 的镜像:异步回调(切会话拉历史)里判断目标会话是否仍是当前选中
  const sessionIdRef = useRef<string | null>(null);
  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  const nextId = () => `m${++idRef.current}`;

  /** 刷新会话列表;失败静默(console),顶栏 health 横幅已提示后端不可达 */
  const refreshSessions = useCallback(async () => {
    try {
      setSessions(await listSessions());
    } catch (err) {
      console.warn('listSessions failed:', err);
    }
  }, []);

  // 首次挂载拉一次会话列表
  useEffect(() => {
    void refreshSessions();
  }, [refreshSessions]);

  /**
   * 消费一条 SSE 流(普通 chat 或断点 resume),把事件打到指定 assistant 气泡。
   * 两条流共用事件处理:回答断点后续跑,chunk/done 继续追加到同一条气泡。
   */
  const consumeStream = useCallback(
    async (
      launch: (onEvent: (ev: ServerEvent) => void, signal: AbortSignal) => Promise<void>,
      assistantId: string,
      controller: AbortController,
    ) => {
      const patch = (fn: (m: ChatMessage) => ChatMessage) =>
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? fn(m) : m)));

      const onEvent = (ev: ServerEvent) => {
        switch (ev.type) {
          case 'session':
            setSessionId(ev.session_id);
            void refreshSessions();
            break;
          case 'chunk':
            patch((m) => ({ ...m, content: m.content + ev.content }));
            break;
          case 'done':
            patch((m) => ({ ...m, status: 'done' }));
            setBreakpoint(null);
            void refreshSessions();
            break;
          case 'error':
            patch((m) => ({ ...m, status: 'error', errorMessage: ev.message }));
            if (ev.code === 404) {
              setSessionId(null);
              void refreshSessions();
            }
            break;
          case 'tool_call':
            setTaskEvents((prev) => [...prev, ev]);
            break;
          case 'confirm_request':
            setTaskEvents((prev) => [...prev, ev]);
            setBreakpoint(ev); // 等用户在任务面板点同意/拒绝
            break;
          case 'ask_user':
            setTaskEvents((prev) => [...prev, ev]);
            setBreakpoint(ev); // 等用户回答/跳过/取消
            break;
        }
      };

      try {
        await launch(onEvent, controller.signal);
        // 流结束但没收到 done 且停在断点:保持 streaming,由用户回答后续跑
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId && m.status === 'streaming' && !pendingRef.current
              ? { ...m, status: 'done' }
              : m),
        );
      } catch (err) {
        if (!controller.signal.aborted) {
          const message = err instanceof Error ? err.message : String(err);
          patch((m) => ({ ...m, status: 'error', errorMessage: `网络错误: ${message}` }));
        }
      } finally {
        setStreaming(false);
        abortRef.current = null;
      }
    },
    [refreshSessions, setBreakpoint],
  );

  const startStream = useCallback(
    async (content: string, model?: string) => {
      const controller = new AbortController();
      abortRef.current = controller;
      setStreaming(true);
      const assistantId = nextId();
      assistantIdRef.current = assistantId;
      setBreakpoint(null);
      setMessages((prev) => [
        ...prev,
        { id: assistantId, role: 'assistant', content: '', status: 'streaming' },
      ]);

      await consumeStream(
        (onEvent, signal) =>
          streamChat(
            { content, session_id: sessionId ?? undefined, model },
            onEvent,
            signal,
          ),
        assistantId,
        controller,
      );
    },
    [sessionId, consumeStream, setBreakpoint],
  );

  /**
   * 回答断点:把 confirm/ask_user 的回答发到 /api/v1/chat/resume,续跑同一条气泡。
   * 无超时:用户点之前一直等,系统不替用户做决定(可靠性原则)。
   */
  const respondToBreakpoint = useCallback(
    async (req: Omit<ResumeRequest, 'session_id' | 'model'>) => {
      const bp = pendingRef.current;
      const sid = sessionIdRef.current;
      const aid = assistantIdRef.current;
      if (!bp || !sid || !aid) {
        console.warn('respondToBreakpoint: 没有待回答的断点或会话');
        return;
      }
      const controller = new AbortController();
      abortRef.current = controller;
      setStreaming(true);
      setBreakpoint(null); // 先清掉,避免续跑流结束又被当成停在断点
      await consumeStream(
        (onEvent, signal) =>
          resumeChat({ ...req, session_id: sid, model: undefined }, onEvent, signal),
        aid,
        controller,
      );
    },
    [consumeStream, setBreakpoint],
  );

  const send = useCallback(
    (content: string, model?: string) => {
      const text = content.trim();
      if (!text || streaming) return;
      lastReqRef.current = { content: text, model };
      setMessages((prev) => [...prev, { id: nextId(), role: 'user', content: text, status: 'done' }]);
      void startStream(text, model);
    },
    [streaming, startStream],
  );

  /** 重发上一条:丢掉出错的 assistant 消息,用同样的请求重新流式 */
  const retry = useCallback(() => {
    const lastReq = lastReqRef.current;
    if (!lastReq || streaming) return;
    setMessages((prev) => {
      const next = [...prev];
      while (next.length > 0 && next[next.length - 1].status === 'error') {
        next.pop();
      }
      return next;
    });
    void startStream(lastReq.content, lastReq.model);
  }, [streaming, startStream]);

  /** 回到"未开始"状态:中断流、清空消息/任务事件/会话。新会话按钮和删除当前会话共用 */
  const resetLocal = useCallback(() => {
    abortRef.current?.abort();
    setMessages([]);
    setSessionId(null);
    setBreakpoint(null);
    assistantIdRef.current = null;
    setTaskEvents([]);
    setStreaming(false);
    setHistoryLoading(false);
  }, [setBreakpoint]);

  const newSession = useCallback(() => resetLocal(), [resetLocal]);

  /** 删除会话:删的是当前会话时同步回到新会话状态 */
  const removeSession = useCallback(
    (id: string) => {
      deleteSession(id)
        .then(() => {
          if (id === sessionIdRef.current) resetLocal();
        })
        .catch((err) => console.warn('deleteSession failed:', err))
        .finally(() => void refreshSessions());
    },
    [refreshSessions, resetLocal],
  );

  /** 切换会话:中断进行中的流 → 清任务事件 → 拉历史消息渲染 */
  const selectSession = useCallback((id: string) => {
    if (id === sessionId) return;
    abortRef.current?.abort();
    setStreaming(false);
    setBreakpoint(null);
    assistantIdRef.current = null;
    setTaskEvents([]);
    setSessionId(id);
    setHistoryLoading(true);
    listMessages(id)
      .then((rows) => {
        // 切换期间用户可能又点了别的会话,只认当前选中的
        if (id !== sessionIdRef.current) return;
        setMessages(toChatMessages(rows));
        // 断线重连恢复:后端该会话若有未答断点,重建回答控件(用户不答就一直等)
        const row = sessions.find((s) => s.session_id === id);
        const bp = pendingToBreakpoint(row?.pending ?? null);
        setBreakpoint(bp);
        assistantIdRef.current = bp ? `h${rows.length}` : null;  // 续跑追加到历史最后一条
      })
      .catch((err) => {
        console.warn('listMessages failed:', err);
        // 历史拉不到:清空显示,避免残留上一个会话的消息
        if (id === sessionIdRef.current) setMessages([]);
      })
      .finally(() => {
        if (id === sessionIdRef.current) setHistoryLoading(false);
      });
  }, [sessionId, sessions, setBreakpoint]);

  // 组件卸载时中断进行中的流
  useEffect(() => () => abortRef.current?.abort(), []);

  return {
    messages,
    sessionId,
    streaming,
    taskEvents,
    sessions,
    historyLoading,
    pendingBreakpoint,
    respondToBreakpoint,
    send,
    retry,
    newSession,
    selectSession,
    removeSession,
  };
}
