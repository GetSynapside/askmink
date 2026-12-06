import { and, eq, gt, gte, isNull, sql } from 'drizzle-orm';
import type { AskminkDb } from '@askmink/db';
import {
  conversations,
  knowledgeSources,
  workspaceInvitations,
  workspaceMembers,
} from '@askmink/db';
import { FREE_PLAN_LIMITS, type WorkspaceQuotaSummary } from '@askmink/shared';
import type { AppConfig } from './config.js';
import type { AuthService } from './auth/index.js';

export interface QuotaDeps {
  db: AskminkDb;
  auth: AuthService;
  config: AppConfig;
  workspaceId: string;
}

/**
 * Returns the UTC calendar month window [periodStart, resetsAt).
 */
export function getMonthlyQuotaPeriod(now = new Date()): {
  periodStart: Date;
  resetsAt: Date;
} {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const periodStart = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
  const resetsAt = new Date(Date.UTC(year, month + 1, 1, 0, 0, 0, 0));
  return { periodStart, resetsAt };
}

/**
 * Counts billable (non-playground) workspace conversations in the current UTC month.
 */
export async function countMonthlyWorkspaceConversations(
  db: AskminkDb,
  workspaceId: string,
  periodStart: Date
): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(conversations)
    .where(
      and(
        eq(conversations.workspaceId, workspaceId),
        gte(conversations.createdAt, periodStart),
        eq(conversations.isPlayground, false)
      )
    );
  return row?.count ?? 0;
}

/**
 * Computes the complete workspace quota & plan summary for Cloud Free, Cloud Plus, or Self-hosted.
 */
export async function getWorkspaceQuotaSummary(
  deps: QuotaDeps
): Promise<WorkspaceQuotaSummary> {
  const now = new Date();
  const { periodStart, resetsAt } = getMonthlyQuotaPeriod(now);
  const isCloud = deps.config.appMode === 'cloud';

  const [isPlus, conversationsUsed, memberRow, inviteRow, knowledgeRow] = await Promise.all([
    deps.auth.isWorkspacePlus(deps.workspaceId),
    countMonthlyWorkspaceConversations(deps.db, deps.workspaceId, periodStart),
    deps.db
      .select({ count: sql<number>`count(*)::int` })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.workspaceId, deps.workspaceId)),
    deps.db
      .select({ count: sql<number>`count(*)::int` })
      .from(workspaceInvitations)
      .where(
        and(
          eq(workspaceInvitations.workspaceId, deps.workspaceId),
          isNull(workspaceInvitations.usedAt),
          isNull(workspaceInvitations.revokedAt),
          gt(workspaceInvitations.expiresAt, now)
        )
      ),
    deps.db
      .select({ count: sql<number>`count(*)::int` })
      .from(knowledgeSources)
      .where(eq(knowledgeSources.workspaceId, deps.workspaceId)),
  ]);

  const members = memberRow[0]?.count ?? 0;
  const pendingInvitations = inviteRow[0]?.count ?? 0;
  const usedSlots = members + pendingInvitations;
  const knowledgeUsed = knowledgeRow[0]?.count ?? 0;

  const limited = isCloud && !isPlus;
  const plan: WorkspaceQuotaSummary['plan'] = !isCloud
    ? 'self-hosted'
    : isPlus
      ? 'plus'
      : 'free';

  const convLimit = limited ? FREE_PLAN_LIMITS.maxMonthlyConversations : null;
  const teamLimit = limited ? FREE_PLAN_LIMITS.maxTeamMembers : null;
  const kbLimit = limited ? FREE_PLAN_LIMITS.maxKnowledgeSources : null;

  return {
    mode: deps.config.appMode,
    isPlus,
    plan,
    period: {
      start: periodStart.toISOString(),
      resetsAt: resetsAt.toISOString(),
    },
    conversations: {
      used: conversationsUsed,
      limit: convLimit,
      remaining: convLimit === null ? null : Math.max(0, convLimit - conversationsUsed),
      excludesPlayground: true,
    },
    team: {
      members,
      pendingInvitations,
      usedSlots,
      limit: teamLimit,
      remaining: teamLimit === null ? null : Math.max(0, teamLimit - usedSlots),
    },
    knowledgeSources: {
      used: knowledgeUsed,
      limit: kbLimit,
      remaining: kbLimit === null ? null : Math.max(0, kbLimit - knowledgeUsed),
    },
  };
}

/**
 * Checks whether a new non-playground conversation can be created under the workspace's monthly Free limit.
 */
export async function assertMonthlyConversationQuota(
  deps: QuotaDeps
): Promise<
  | { allowed: true }
  | { allowed: false; used: number; limit: number; resetsAt: Date }
> {
  if (deps.config.appMode !== 'cloud') return { allowed: true };
  if (await deps.auth.isWorkspacePlus(deps.workspaceId)) return { allowed: true };

  const { periodStart, resetsAt } = getMonthlyQuotaPeriod();
  const used = await countMonthlyWorkspaceConversations(deps.db, deps.workspaceId, periodStart);
  if (used >= FREE_PLAN_LIMITS.maxMonthlyConversations) {
    return {
      allowed: false,
      used,
      limit: FREE_PLAN_LIMITS.maxMonthlyConversations,
      resetsAt,
    };
  }
  return { allowed: true };
}
