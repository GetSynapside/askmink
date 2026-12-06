import { describe, expect, it, vi } from 'vitest';
import {
  assertMonthlyConversationQuota,
  getMonthlyQuotaPeriod,
  getWorkspaceQuotaSummary,
} from '../src/quota.js';

function createMockDb(counts: number[]) {
  let callIndex = 0;
  return {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(async () => [{ count: counts[callIndex++] ?? 0 }]),
      })),
    })),
  } as any;
}

describe('Monthly Quota Helpers', () => {
  it('computes UTC calendar month periodStart and resetsAt boundaries', () => {
    const midMonth = new Date('2026-12-15T18:30:45.123Z');
    const { periodStart, resetsAt } = getMonthlyQuotaPeriod(midMonth);
    expect(periodStart.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(resetsAt.toISOString()).toBe('2027-01-01T00:00:00.000Z');

    const exactStart = new Date('2026-02-01T00:00:00.000Z');
    const feb = getMonthlyQuotaPeriod(exactStart);
    expect(feb.periodStart.toISOString()).toBe('2026-02-01T00:00:00.000Z');
    expect(feb.resetsAt.toISOString()).toBe('2026-03-01T00:00:00.000Z');
  });

  it('returns Free plan limits (500 conversations, 3 team slots, 50 KB sources) in Cloud Free mode', async () => {
    const db = createMockDb([142, 2, 1, 12]);
    const auth = { isWorkspacePlus: vi.fn(async () => false) } as any;
    const config = { appMode: 'cloud' } as any;

    const summary = await getWorkspaceQuotaSummary({
      db,
      auth,
      config,
      workspaceId: 'ws-1',
    });

    expect(summary.mode).toBe('cloud');
    expect(summary.isPlus).toBe(false);
    expect(summary.plan).toBe('free');
    expect(summary.conversations).toEqual({
      used: 142,
      limit: 500,
      remaining: 358,
      excludesPlayground: true,
    });
    expect(summary.team).toEqual({
      members: 2,
      pendingInvitations: 1,
      usedSlots: 3,
      limit: 3,
      remaining: 0,
    });
    expect(summary.knowledgeSources).toEqual({
      used: 12,
      limit: 50,
      remaining: 38,
    });
  });

  it('returns null limits (unlimited) for Cloud Plus and Self-hosted workspaces', async () => {
    const plusDb = createMockDb([900, 5, 2, 120]);
    const plusAuth = { isWorkspacePlus: vi.fn(async () => true) } as any;
    const plusSummary = await getWorkspaceQuotaSummary({
      db: plusDb,
      auth: plusAuth,
      config: { appMode: 'cloud' } as any,
      workspaceId: 'ws-plus',
    });
    expect(plusSummary.plan).toBe('plus');
    expect(plusSummary.conversations.limit).toBeNull();
    expect(plusSummary.team.limit).toBeNull();
    expect(plusSummary.knowledgeSources.limit).toBeNull();

    const shDb = createMockDb([700, 10, 0, 80]);
    const shAuth = { isWorkspacePlus: vi.fn(async () => true) } as any;
    const shSummary = await getWorkspaceQuotaSummary({
      db: shDb,
      auth: shAuth,
      config: { appMode: 'self-hosted' } as any,
      workspaceId: 'ws-sh',
    });
    expect(shSummary.plan).toBe('self-hosted');
    expect(shSummary.conversations.limit).toBeNull();
    expect(shSummary.team.limit).toBeNull();
  });

  it('blocks new non-playground conversations at 500 only in Cloud Free mode', async () => {
    const freeAuth = { isWorkspacePlus: vi.fn(async () => false) } as any;

    const under = await assertMonthlyConversationQuota({
      db: createMockDb([499]),
      auth: freeAuth,
      config: { appMode: 'cloud' } as any,
      workspaceId: 'ws-free',
    });
    expect(under).toEqual({ allowed: true });

    const atLimit = await assertMonthlyConversationQuota({
      db: createMockDb([500]),
      auth: freeAuth,
      config: { appMode: 'cloud' } as any,
      workspaceId: 'ws-free',
    });
    expect(atLimit.allowed).toBe(false);
    if (!atLimit.allowed) {
      expect(atLimit.used).toBe(500);
      expect(atLimit.limit).toBe(500);
      expect(atLimit.resetsAt).toBeInstanceOf(Date);
    }

    const selfHosted = await assertMonthlyConversationQuota({
      db: createMockDb([999]),
      auth: freeAuth,
      config: { appMode: 'self-hosted' } as any,
      workspaceId: 'ws-sh',
    });
    expect(selfHosted).toEqual({ allowed: true });
  });
});
