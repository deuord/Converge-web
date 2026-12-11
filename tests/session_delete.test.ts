// tests/session_delete.test.ts — 双击删除的状态机(单次点击只确认、不删除)
import { describe, expect, it } from 'vitest';
import { nextDeleteConfirm } from '../src/components/SessionPanel';

describe('双击删除确认', () => {
  it('第一次点击:不删除,进入待确认态', () => {
    expect(nextDeleteConfirm(null, 's1')).toEqual({ delete: false, confirm: 's1' });
  });

  it('第二次点同一项:真删除,确认态清空', () => {
    expect(nextDeleteConfirm('s1', 's1')).toEqual({ delete: true, confirm: null });
  });

  it('待确认态点另一项:换目标,不误删', () => {
    // 用户先点了 s1 进入确认态,又点 s2 → 应改成确认 s2,绝不能删 s1
    expect(nextDeleteConfirm('s1', 's2')).toEqual({ delete: false, confirm: 's2' });
  });

  it('点第三项后才再点回原项:只有连续点同一项才删', () => {
    let state: { delete: boolean; confirm: string | null } = { delete: false, confirm: null };
    for (const id of ['s1', 's2', 's1']) {
      state = nextDeleteConfirm(state.confirm, id);
    }
    // s1 进入确认 → 点 s2 换目标 → 再点 s1 又只是进入确认,不删
    expect(state).toEqual({ delete: false, confirm: 's1' });
  });
});
