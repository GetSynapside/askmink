import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  Check,
  Copy,
  Gauge,
  Link2,
  Plus,
  RotateCcw,
  Shield,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import type { SupportedLanguage, WorkspaceQuotaSummary } from '@askmink/shared';
import { apiRequest } from '@/lib/api';
import { invalidateQueryCache, useCachedQuery } from '@/lib/query-cache';
import {
  formatQuotaResetInfo,
  getQuotaTone,
  PLUS_PRICING_URL,
  QUOTA_LOCALES,
} from '@/lib/quota';
import {
  NoticeBanner,
  SortableTableHead,
  TableFilteredEmpty,
  TableScrollRegion,
  TableSearchToolbar,
  formatTimestamp,
  type SortDir,
} from '@/components/DataTableControls';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  BackgroundSyncIndicator,
  Skeleton,
  TableRowsSkeleton,
} from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { TableCell, TableRow } from '@/components/ui/table';

interface TeamMember {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  maskedEmail: string;
  role: 'owner' | 'admin' | 'member';
  authProvider: string;
  joinedAt: string;
}

interface WorkspaceInvitationItem {
  id: string;
  email: string | null;
  role: 'admin' | 'member';
  status: 'pending' | 'used' | 'expired' | 'revoked';
  expiresAt: string;
  usedAt?: string | null;
  revokedAt?: string | null;
  createdAt: string;
}

const TEAM_LOCALES: Record<SupportedLanguage, string> = {
  en: 'en-US',
  pt: 'pt-BR',
  es: 'es-ES',
};

type MemberSortField = 'joinedAt' | 'name' | 'role';
type InviteSortField = 'createdAt' | 'target' | 'role' | 'status' | 'expiresAt';

export function TeamView({
  currentUser,
  appMode = 'self-hosted',
  isPlus = false,
  lang = 'en',
  t,
  onNavigate,
}: {
  currentUser: { userId: string; workspaceId?: string; role: string; workspaceName?: string };
  appMode?: 'self-hosted' | 'cloud';
  isPlus?: boolean;
  lang?: SupportedLanguage;
  t: Record<string, string>;
  onNavigate?: (tab: string) => void;
}) {
  const locale = TEAM_LOCALES[lang] || 'en-US';
  const isOwner = currentUser.role === 'owner';
  const canManage = isOwner || currentUser.role === 'admin';

  const {
    data: teamData,
    isLoading: loading,
    isValidating,
    error: queryError,
    setData,
  } = useCachedQuery<{
    members: TeamMember[];
    invitations: WorkspaceInvitationItem[];
    quota: WorkspaceQuotaSummary | null;
  }>(
    `team/${currentUser.workspaceId || currentUser.userId}:${currentUser.role}`,
    async () => {
      const [membersRes, invRes, quotaRes] = await Promise.all([
        apiRequest<{ items: TeamMember[] }>('/api/team/members'),
        canManage
          ? apiRequest<{ items: WorkspaceInvitationItem[] }>('/api/team/invitations')
          : Promise.resolve({ items: [] as WorkspaceInvitationItem[] }),
        apiRequest<{ quota: WorkspaceQuotaSummary }>('/api/account/quota').catch(() => ({
          quota: null,
        })),
      ]);
      return {
        members: membersRes.items || [],
        invitations: invRes.items || [],
        quota: quotaRes.quota ?? null,
      };
    }
  );
  const members = teamData?.members || [];
  const invitations = teamData?.invitations || [];
  const quota = teamData?.quota ?? null;
  const effectiveIsPlus = quota ? quota.isPlus : isPlus;
  const isFreeCloud = (quota?.mode ?? appMode) === 'cloud' && !effectiveIsPlus;
  const activePendingInvites = canManage
    ? invitations.filter((inv) => inv.status === 'pending').length
    : (quota?.team.pendingInvitations ?? 0);
  const usedTeamSlots = members.length + activePendingInvites;
  const teamLimit = isFreeCloud ? (quota?.team.limit ?? 3) : null;
  const teamRemaining = teamLimit !== null ? Math.max(0, teamLimit - usedTeamSlots) : null;
  const teamAtLimit = teamLimit !== null && usedTeamSlots >= teamLimit;
  const teamTone = getQuotaTone(usedTeamSlots, teamLimit);

  const convUsed = quota?.conversations.used ?? 0;
  const convLimit = isFreeCloud ? (quota?.conversations.limit ?? 500) : null;
  const convTone = getQuotaTone(convUsed, convLimit);
  const resetInfo = quota?.period.resetsAt
    ? formatQuotaResetInfo(quota.period.resetsAt, QUOTA_LOCALES[lang] || locale, t)
    : null;
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Invite modal state
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'member' | 'admin'>('member');
  const [expiresInDays, setExpiresInDays] = useState('7');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Members search, filter & sort
  const [memberSearch, setMemberSearch] = useState('');
  const [memberRoleFilter, setMemberRoleFilter] = useState<'all' | 'owner' | 'admin' | 'member'>('all');
  const [memberSortField, setMemberSortField] = useState<MemberSortField>('joinedAt');
  const [memberSortDir, setMemberSortDir] = useState<SortDir>('asc');

  // Invitations search, filter & sort
  const [inviteSearch, setInviteSearch] = useState('');
  const [inviteStatusFilter, setInviteStatusFilter] = useState<
    'all' | WorkspaceInvitationItem['status']
  >('all');
  const [inviteRoleFilter, setInviteRoleFilter] = useState<'all' | 'admin' | 'member'>('all');
  const [inviteSortField, setInviteSortField] = useState<InviteSortField>('createdAt');
  const [inviteSortDir, setInviteSortDir] = useState<SortDir>('desc');

  // Remove member confirmation
  const [memberToRemove, setMemberToRemove] = useState<TeamMember | null>(null);
  const [removingMember, setRemovingMember] = useState(false);

  useEffect(() => {
    if (queryError) {
      setNotice({ type: 'err', text: queryError.message });
    }
  }, [queryError]);

  const collator = useMemo(
    () => new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }),
    [locale]
  );

  const hasMemberFilters = memberSearch.trim() !== '' || memberRoleFilter !== 'all';
  const hasInviteFilters =
    inviteSearch.trim() !== '' || inviteStatusFilter !== 'all' || inviteRoleFilter !== 'all';

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    const list = members.filter((m) => {
      if (memberRoleFilter !== 'all' && m.role !== memberRoleFilter) return false;
      if (q) {
        const match =
          String(m.name || '').toLowerCase().includes(q) ||
          String(m.maskedEmail || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });

    const roleRank = (role: TeamMember['role']) => (role === 'owner' ? 0 : role === 'admin' ? 1 : 2);
    const factor = memberSortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (memberSortField) {
        case 'name':
          return factor * collator.compare(String(a.name || ''), String(b.name || ''));
        case 'role': {
          const diff = roleRank(a.role) - roleRank(b.role);
          return diff !== 0 ? factor * diff : collator.compare(String(a.name || ''), String(b.name || ''));
        }
        case 'joinedAt':
        default: {
          const aTime = new Date(a.joinedAt || 0).getTime();
          const bTime = new Date(b.joinedAt || 0).getTime();
          return factor * (aTime - bTime);
        }
      }
    });
  }, [members, memberSearch, memberRoleFilter, memberSortField, memberSortDir, collator]);

  const filteredInvitations = useMemo(() => {
    const q = inviteSearch.trim().toLowerCase();
    const list = invitations.filter((inv) => {
      if (inviteStatusFilter !== 'all' && inv.status !== inviteStatusFilter) return false;
      if (inviteRoleFilter !== 'all' && inv.role !== inviteRoleFilter) return false;
      if (q) {
        const targetText = String(inv.email || t.teamOpenInviteLink || 'open').toLowerCase();
        if (!targetText.includes(q)) return false;
      }
      return true;
    });

    const factor = inviteSortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (inviteSortField) {
        case 'target':
          return factor * collator.compare(String(a.email || ''), String(b.email || ''));
        case 'role':
          return factor * collator.compare(a.role, b.role);
        case 'status':
          return factor * collator.compare(a.status, b.status);
        case 'expiresAt': {
          const aTime = new Date(a.expiresAt || 0).getTime();
          const bTime = new Date(b.expiresAt || 0).getTime();
          return factor * (aTime - bTime);
        }
        case 'createdAt':
        default: {
          const aTime = new Date(a.createdAt || 0).getTime();
          const bTime = new Date(b.createdAt || 0).getTime();
          return factor * (aTime - bTime);
        }
      }
    });
  }, [
    invitations,
    inviteSearch,
    inviteStatusFilter,
    inviteRoleFilter,
    inviteSortField,
    inviteSortDir,
    collator,
    t.teamOpenInviteLink,
  ]);

  function handleMemberSort(field: MemberSortField) {
    if (memberSortField === field) {
      setMemberSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setMemberSortField(field);
      setMemberSortDir('asc');
    }
  }

  function handleInviteSort(field: InviteSortField) {
    if (inviteSortField === field) {
      setInviteSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setInviteSortField(field);
      setInviteSortDir('asc');
    }
  }

  function openInviteModal() {
    setInviteError(null);
    setGeneratedLink(null);
    setCopiedLink(false);
    setInviteEmail('');
    setInviteRole('member');
    setExpiresInDays('7');
    setInviteOpen(true);
  }

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    if (creatingInvite) return;
    setCreatingInvite(true);
    setInviteError(null);
    setGeneratedLink(null);
    try {
      const res = await apiRequest<{ invitation: WorkspaceInvitationItem; inviteUrl: string }>(
        '/api/team/invitations',
        {
          method: 'POST',
          body: {
            email: inviteEmail.trim() || undefined,
            role: inviteRole,
            expiresInDays: Number(expiresInDays) || 7,
          },
        }
      );
      setGeneratedLink(res.inviteUrl);
      setInviteEmail('');
      setData((prev) => ({
        members: prev?.members || [],
        invitations: [res.invitation, ...(prev?.invitations || [])],
        quota: prev?.quota ?? null,
      }));
      invalidateQueryCache('account/quota');
      setNotice({
        type: 'ok',
        text: t.teamInviteCreated || 'One-time invitation link generated.',
      });
    } catch (err) {
      setInviteError((err as Error).message);
    } finally {
      setCreatingInvite(false);
    }
  }

  async function handleCopyLink() {
    if (!generatedLink) return;
    try {
      await navigator.clipboard.writeText(generatedLink);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  async function handleRevokeInvite(invitationId: string) {
    setNotice(null);
    const prevSnapshot = teamData;
    setData((prev) => ({
      members: prev?.members || [],
      invitations: (prev?.invitations || []).map((inv) =>
        inv.id === invitationId ? { ...inv, status: 'revoked' } : inv
      ),
      quota: prev?.quota ?? null,
    }));
    try {
      await apiRequest(`/api/team/invitations/${invitationId}`, { method: 'DELETE' });
      invalidateQueryCache('account/quota');
    } catch (err) {
      if (prevSnapshot) setData(prevSnapshot);
      setNotice({ type: 'err', text: (err as Error).message });
    }
  }

  async function handleRoleChange(userId: string, nextRole: 'admin' | 'member') {
    setNotice(null);
    const prevSnapshot = teamData;
    setData((prev) => ({
      invitations: prev?.invitations || [],
      members: (prev?.members || []).map((m) =>
        m.userId === userId ? { ...m, role: nextRole } : m
      ),
      quota: prev?.quota ?? null,
    }));
    try {
      await apiRequest(`/api/team/members/${userId}/role`, {
        method: 'PATCH',
        body: { role: nextRole },
      });
      setNotice({ type: 'ok', text: t.teamRoleUpdated || 'Member role updated.' });
    } catch (err) {
      if (prevSnapshot) setData(prevSnapshot);
      setNotice({ type: 'err', text: (err as Error).message });
    }
  }

  async function confirmRemoveMember() {
    if (!memberToRemove || removingMember) return;
    setRemovingMember(true);
    setNotice(null);
    try {
      await apiRequest(`/api/team/members/${memberToRemove.userId}`, { method: 'DELETE' });
      setData((prev) => ({
        invitations: prev?.invitations || [],
        members: (prev?.members || []).filter((m) => m.userId !== memberToRemove.userId),
        quota: prev?.quota ?? null,
      }));
      invalidateQueryCache('account/quota');
      setMemberToRemove(null);
      setNotice({
        type: 'ok',
        text: t.teamMemberRemoved || 'Member removed and active sessions invalidated.',
      });
    } catch (err) {
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setRemovingMember(false);
    }
  }

  function statusVariant(
    status: WorkspaceInvitationItem['status']
  ): 'default' | 'secondary' | 'destructive' | 'outline' {
    switch (status) {
      case 'pending':
        return 'default';
      case 'used':
        return 'secondary';
      case 'revoked':
      case 'expired':
        return 'outline';
      default:
        return 'outline';
    }
  }

  function formatInviteStatus(status: WorkspaceInvitationItem['status']): string {
    switch (status) {
      case 'pending':
        return t.teamInviteStatusPending || 'Pending';
      case 'used':
        return t.teamInviteStatusUsed || 'Used';
      case 'revoked':
        return t.teamInviteStatusRevoked || 'Revoked';
      case 'expired':
        return t.teamInviteStatusExpired || 'Expired';
      default:
        return status;
    }
  }

  return (
    <div className="page-enter flex-1 overflow-y-auto sidebar-scroll p-5 lg:p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl font-semibold text-foreground tracking-tight">
                {t.teamTitle || 'Team & Invitations'}
              </h1>
              {isFreeCloud && (
                <Badge variant="secondary">{t.planFreeBadge || 'Free plan'}</Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {t.teamSubtitle ||
                'Manage workspace members and generate one-time invitation links to add new users.'}
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <BackgroundSyncIndicator active={isValidating && !loading} label={t.syncing} />
            {canManage && (
              <Button type="button" onClick={openInviteModal} disabled={!loading && teamAtLimit}>
                <UserPlus className="size-3.5" aria-hidden="true" />
                <span>{t.teamNewInviteBtn || 'New Invitation'}</span>
              </Button>
            )}
          </div>
        </div>

        <NoticeBanner
          notice={notice}
          onDismiss={() => setNotice(null)}
          dismissLabel={t.closeNotice}
        />

        {isFreeCloud && !loading && (
          <Card className="p-4 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  <Gauge className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-foreground">
                    {t.quotaFreeLimitsTitle || 'Free plan limits (Cloud)'}
                  </h2>
                </div>
                <p className="text-xs text-muted-foreground">
                  {t.quotaFreeLimitsDesc ||
                    'This workspace is on the Free Cloud plan, limited to 3 team users and 500 monthly conversations per workspace (plus 50 knowledge sources).'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onNavigate && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onNavigate('account/quota')}
                  >
                    <span>{t.quotaViewDetails || 'View quota'}</span>
                  </Button>
                )}
                <Button asChild size="sm">
                  <a href={PLUS_PRICING_URL} target="_blank" rel="noopener noreferrer">
                    <Sparkles className="size-3.5" aria-hidden="true" />
                    <span>{t.quotaUpgradePlusBtn || 'Upgrade to Plus'}</span>
                    <ArrowUpRight className="size-3.5" aria-hidden="true" />
                  </a>
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-foreground">
                    {t.quotaTeamTitle || 'Team users'}
                  </span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {usedTeamSlots} / {teamLimit}
                  </span>
                </div>
                <Progress
                  value={teamTone.pct}
                  className={teamTone.trackClass}
                  indicatorClassName={teamTone.indicatorClass}
                  aria-label={t.quotaTeamTitle || 'Team users'}
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <span>
                    {(t.quotaTeamBreakdown || '{members} active · {pending} pending invites')
                      .replace('{members}', String(members.length))
                      .replace('{pending}', String(activePendingInvites))}
                  </span>
                  <span className="tabular-nums">
                    {(t.quotaTeamSeatsLeft || '{remaining} seats available').replace(
                      '{remaining}',
                      String(teamRemaining ?? 0)
                    )}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-foreground">
                    {t.quotaMonthlyConversationsWorkspace || 'Workspace monthly conversations'}
                  </span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {convUsed.toLocaleString(locale)} / {(convLimit ?? 500).toLocaleString(locale)}
                  </span>
                </div>
                <Progress
                  value={convTone.pct}
                  className={convTone.trackClass}
                  indicatorClassName={convTone.indicatorClass}
                  aria-label={
                    t.quotaMonthlyConversationsWorkspace || 'Workspace monthly conversations'
                  }
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <span>
                    {t.quotaExcludesPlayground || 'Per workspace · Playground tests do not count'}
                  </span>
                  {resetInfo && (
                    <span className="inline-flex items-center gap-1">
                      <CalendarClock className="size-3 shrink-0" aria-hidden="true" />
                      <span>
                        {t.quotaResetsOn || 'Resets on'} {resetInfo.dateLabel}
                      </span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            {teamAtLimit && canManage && (
              <Alert variant="warning">
                <AlertTriangle className="size-4" aria-hidden="true" />
                <AlertTitle className="text-xs font-semibold">
                  {t.quotaTeamTitle || 'Team users'} ({usedTeamSlots}/{teamLimit})
                </AlertTitle>
                <AlertDescription className="text-xs">
                  {t.teamSeatLimitReached ||
                    'Free plan limit of 3 team users reached. Revoke a pending invitation, remove a member, or upgrade to Plus to add more users.'}
                </AlertDescription>
              </Alert>
            )}
          </Card>
        )}

        {/* Members Table */}
        <Card className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Users className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
              <h2 id="team-members-heading" className="text-sm font-semibold text-foreground truncate">
                {t.teamMembersHeading || 'Workspace Members'}
              </h2>
              {loading ? (
                <Skeleton className="h-5 w-7 rounded-full" />
              ) : (
                <Badge variant="secondary" className="tabular-nums">
                  {hasMemberFilters
                    ? `${filteredMembers.length}/${members.length}`
                    : teamLimit !== null
                      ? `${members.length} / ${teamLimit}`
                      : members.length}
                </Badge>
              )}
            </div>

            {hasMemberFilters && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => {
                  setMemberSearch('');
                  setMemberRoleFilter('all');
                }}
                className="text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="size-3" aria-hidden="true" />
                <span>{t.tableClearFilters || 'Clear filters'}</span>
              </Button>
            )}
          </div>

          {members.length > 0 && (
            <TableSearchToolbar
              searchValue={memberSearch}
              onSearchChange={setMemberSearch}
              searchPlaceholder={t.teamMembersSearchPh || 'Search member by name or email...'}
            >
              <Select
                value={memberRoleFilter}
                onValueChange={(v) =>
                  setMemberRoleFilter(v as 'all' | 'owner' | 'admin' | 'member')
                }
              >
                <SelectTrigger
                  aria-label={t.teamRoleLabel || 'Role'}
                  className="w-full sm:w-36 bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t.teamFilterRoleAll || 'All roles'}</SelectItem>
                  <SelectItem value="owner">Owner</SelectItem>
                  <SelectItem value="admin">{t.roleAdmin || 'Admin'}</SelectItem>
                  <SelectItem value="member">{t.roleMember || 'Member'}</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={`${memberSortField}_${memberSortDir}`}
                onValueChange={(value) => {
                  const [field, dir] = value.split('_') as [MemberSortField, SortDir];
                  if (field && (dir === 'asc' || dir === 'desc')) {
                    setMemberSortField(field);
                    setMemberSortDir(dir);
                  }
                }}
              >
                <SelectTrigger
                  aria-label={t.tableSortLabel || 'Sort by'}
                  className="w-full sm:w-44 bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="joinedAt_asc">
                    {t.tableSortOldest || 'Oldest first'}
                  </SelectItem>
                  <SelectItem value="joinedAt_desc">
                    {t.tableSortNewest || 'Newest first'}
                  </SelectItem>
                  <SelectItem value="name_asc">{t.tableSortNameAsc || 'Name (A–Z)'}</SelectItem>
                  <SelectItem value="name_desc">{t.tableSortNameDesc || 'Name (Z–A)'}</SelectItem>
                  <SelectItem value="role_asc">{t.teamRoleLabel || 'Role'}</SelectItem>
                </SelectContent>
              </Select>
            </TableSearchToolbar>
          )}

          {loading ? (
            <TableRowsSkeleton rows={3} columns={4} label={t.loadingApp || 'Loading...'} />
          ) : filteredMembers.length === 0 ? (
            <TableFilteredEmpty
              title={t.tableFilteredEmptyTitle || 'No matching items'}
              hint={t.tableFilteredEmptyHint || 'Try adjusting your search or filters.'}
              clearLabel={t.tableClearFilters || 'Clear filters'}
              onClear={() => {
                setMemberSearch('');
                setMemberRoleFilter('all');
              }}
            />
          ) : (
            <TableScrollRegion labelledBy="team-members-heading">
              <table className="w-full min-w-[580px] caption-bottom text-xs">
                <caption className="visually-hidden">
                  {t.teamMembersHeading || 'Workspace Members'}
                </caption>
                <thead className="[&_tr]:border-b bg-muted/40">
                  <tr className="border-b border-border">
                    <SortableTableHead
                      label={t.teamColMember || 'Member'}
                      active={memberSortField === 'name'}
                      direction={memberSortDir}
                      onSort={() => handleMemberSort('name')}
                      sortDescription={t.tableSortableDesc}
                    />
                    <SortableTableHead
                      label={t.teamRoleLabel || 'Role'}
                      active={memberSortField === 'role'}
                      direction={memberSortDir}
                      onSort={() => handleMemberSort('role')}
                      sortDescription={t.tableSortableDesc}
                      className="w-36"
                    />
                    <SortableTableHead
                      label={t.teamColJoined || 'Joined'}
                      active={memberSortField === 'joinedAt'}
                      direction={memberSortDir}
                      onSort={() => handleMemberSort('joinedAt')}
                      sortDescription={t.tableSortableDesc}
                      className="w-40"
                    />
                    {canManage && (
                      <th scope="col" className="h-9 px-3 w-16 text-right">
                        <span className="visually-hidden">{t.actions || 'Actions'}</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="[&_tr:last-child]:border-0">
                  {filteredMembers.map((m) => {
                    const isSelf = m.userId === currentUser.userId;
                    const canRemove =
                      canManage &&
                      !isSelf &&
                      m.role !== 'owner' &&
                      (isOwner || m.role === 'member');
                    const joinedTs = formatTimestamp(m.joinedAt, locale);
                    return (
                      <TableRow key={m.userId}>
                        <TableCell>
                          <div className="flex items-center gap-2.5">
                            <Avatar className="size-7">
                              <AvatarFallback className="text-[11px] font-semibold">
                                {(m.name || 'U').slice(0, 2).toUpperCase()}
                              </AvatarFallback>
                            </Avatar>
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-foreground truncate">
                                {m.name} {isSelf ? `(${t.teamYou || 'you'})` : ''}
                              </p>
                              <p className="text-[11px] text-muted-foreground truncate">
                                {m.maskedEmail}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          {isOwner && !isSelf && m.role !== 'owner' ? (
                            <Select
                              value={m.role}
                              onValueChange={(v) =>
                                handleRoleChange(m.userId, v === 'admin' ? 'admin' : 'member')
                              }
                            >
                              <SelectTrigger className="h-7 w-28 text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="member">{t.roleMember || 'Member'}</SelectItem>
                                <SelectItem value="admin">{t.roleAdmin || 'Admin'}</SelectItem>
                              </SelectContent>
                            </Select>
                          ) : (
                            <Badge
                              variant={m.role === 'owner' ? 'default' : 'secondary'}
                              className="uppercase text-[10px]"
                            >
                              {m.role}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                          {joinedTs ? (
                            <time dateTime={joinedTs.iso} title={joinedTs.full}>
                              {joinedTs.short}
                            </time>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        {canManage && (
                          <TableCell className="text-right">
                            {canRemove && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => setMemberToRemove(m)}
                                aria-label={t.teamRemoveMember || 'Remove member'}
                                className="text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="size-4" aria-hidden="true" />
                              </Button>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                </tbody>
              </table>
            </TableScrollRegion>
          )}
        </Card>

        {/* Invitations History */}
        {canManage && (
          <Card className="overflow-hidden">
            <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Shield className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
                <h2 id="team-invites-heading" className="text-sm font-semibold text-foreground truncate">
                  {t.teamInvitationsHeading || 'Invitation Links'}
                </h2>
                {loading ? (
                  <Skeleton className="h-5 w-7 rounded-full" />
                ) : (
                  <Badge variant="secondary" className="tabular-nums">
                    {hasInviteFilters
                      ? `${filteredInvitations.length}/${invitations.length}`
                      : invitations.length}
                  </Badge>
                )}
              </div>

              {hasInviteFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setInviteSearch('');
                    setInviteStatusFilter('all');
                    setInviteRoleFilter('all');
                  }}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <RotateCcw className="size-3" aria-hidden="true" />
                  <span>{t.tableClearFilters || 'Clear filters'}</span>
                </Button>
              )}
            </div>

            {invitations.length > 0 && (
              <TableSearchToolbar
                searchValue={inviteSearch}
                onSearchChange={setInviteSearch}
                searchPlaceholder={t.teamInvitesSearchPh || 'Search invitation by target email...'}
              >
                <Select
                  value={inviteStatusFilter}
                  onValueChange={(v) =>
                    setInviteStatusFilter(v as 'all' | WorkspaceInvitationItem['status'])
                  }
                >
                  <SelectTrigger
                    aria-label={t.tableColStatus || 'Status'}
                    className="w-full sm:w-36 bg-background"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">
                      {t.tableStatusFilterAll || 'All statuses'}
                    </SelectItem>
                    <SelectItem value="pending">
                      {t.teamInviteStatusPending || 'Pending'}
                    </SelectItem>
                    <SelectItem value="used">{t.teamInviteStatusUsed || 'Used'}</SelectItem>
                    <SelectItem value="revoked">
                      {t.teamInviteStatusRevoked || 'Revoked'}
                    </SelectItem>
                    <SelectItem value="expired">
                      {t.teamInviteStatusExpired || 'Expired'}
                    </SelectItem>
                  </SelectContent>
                </Select>

                <Select
                  value={inviteRoleFilter}
                  onValueChange={(v) => setInviteRoleFilter(v as 'all' | 'admin' | 'member')}
                >
                  <SelectTrigger
                    aria-label={t.teamRoleLabel || 'Role'}
                    className="w-full sm:w-32 bg-background"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t.teamFilterRoleAll || 'All roles'}</SelectItem>
                    <SelectItem value="admin">{t.roleAdmin || 'Admin'}</SelectItem>
                    <SelectItem value="member">{t.roleMember || 'Member'}</SelectItem>
                  </SelectContent>
                </Select>

                <Select
                  value={`${inviteSortField}_${inviteSortDir}`}
                  onValueChange={(value) => {
                    const [field, dir] = value.split('_') as [InviteSortField, SortDir];
                    if (field && (dir === 'asc' || dir === 'desc')) {
                      setInviteSortField(field);
                      setInviteSortDir(dir);
                    }
                  }}
                >
                  <SelectTrigger
                    aria-label={t.tableSortLabel || 'Sort by'}
                    className="w-full sm:w-44 bg-background"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="createdAt_desc">
                      {t.tableSortNewest || 'Newest first'}
                    </SelectItem>
                    <SelectItem value="createdAt_asc">
                      {t.tableSortOldest || 'Oldest first'}
                    </SelectItem>
                    <SelectItem value="expiresAt_asc">
                      {t.teamColExpires || 'Expires'}
                    </SelectItem>
                    <SelectItem value="status_asc">{t.tableColStatus || 'Status'}</SelectItem>
                  </SelectContent>
                </Select>
              </TableSearchToolbar>
            )}

            {loading ? (
              <TableRowsSkeleton rows={2} columns={4} label={t.loadingApp || 'Loading...'} />
            ) : invitations.length === 0 ? (
              <div className="px-6 py-10 text-center space-y-4">
                <EmptyState
                  icon={Link2}
                  title={t.teamNoInvitations || 'No invitation links created yet.'}
                  hint={
                    t.teamGenerateInviteDesc ||
                    'Create a secure one-time link to invite a collaborator to this workspace.'
                  }
                  compact
                />
                <Button type="button" onClick={openInviteModal} disabled={teamAtLimit}>
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>{t.teamNewInviteBtn || 'New Invitation'}</span>
                </Button>
              </div>
            ) : filteredInvitations.length === 0 ? (
              <TableFilteredEmpty
                title={t.tableFilteredEmptyTitle || 'No matching items'}
                hint={t.tableFilteredEmptyHint || 'Try adjusting your search or filters.'}
                clearLabel={t.tableClearFilters || 'Clear filters'}
                onClear={() => {
                  setInviteSearch('');
                  setInviteStatusFilter('all');
                  setInviteRoleFilter('all');
                }}
              />
            ) : (
              <TableScrollRegion labelledBy="team-invites-heading">
                <table className="w-full min-w-[620px] caption-bottom text-xs">
                  <caption className="visually-hidden">
                    {t.teamInvitationsHeading || 'Invitation Links'}
                  </caption>
                  <thead className="[&_tr]:border-b bg-muted/40">
                    <tr className="border-b border-border">
                      <SortableTableHead
                        label={t.teamColTarget || 'Target'}
                        active={inviteSortField === 'target'}
                        direction={inviteSortDir}
                        onSort={() => handleInviteSort('target')}
                        sortDescription={t.tableSortableDesc}
                      />
                      <SortableTableHead
                        label={t.teamRoleLabel || 'Role'}
                        active={inviteSortField === 'role'}
                        direction={inviteSortDir}
                        onSort={() => handleInviteSort('role')}
                        sortDescription={t.tableSortableDesc}
                        className="w-28"
                      />
                      <SortableTableHead
                        label={t.status || 'Status'}
                        active={inviteSortField === 'status'}
                        direction={inviteSortDir}
                        onSort={() => handleInviteSort('status')}
                        sortDescription={t.tableSortableDesc}
                        className="w-28"
                      />
                      <SortableTableHead
                        label={t.teamColExpires || 'Expires'}
                        active={inviteSortField === 'expiresAt'}
                        direction={inviteSortDir}
                        onSort={() => handleInviteSort('expiresAt')}
                        sortDescription={t.tableSortableDesc}
                        className="w-40"
                      />
                      <th scope="col" className="h-9 px-3 w-28 text-right">
                        <span className="visually-hidden">{t.actions || 'Actions'}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="[&_tr:last-child]:border-0">
                    {filteredInvitations.map((inv) => {
                      const expiresTs = formatTimestamp(inv.expiresAt, locale);
                      return (
                        <TableRow key={inv.id}>
                          <TableCell className="text-xs max-w-[260px] truncate">
                            {inv.email || (
                              <span className="text-muted-foreground italic">
                                {t.teamOpenInviteLink || 'Any email (open one-time link)'}
                              </span>
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="uppercase text-[10px]">
                              {inv.role}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge variant={statusVariant(inv.status)} className="text-[10px]">
                              {formatInviteStatus(inv.status)}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                            {expiresTs ? (
                              <time dateTime={expiresTs.iso} title={expiresTs.full}>
                                {expiresTs.short}
                              </time>
                            ) : (
                              '—'
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            {inv.status === 'pending' && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => handleRevokeInvite(inv.id)}
                                className="h-7 text-xs text-muted-foreground hover:text-destructive"
                              >
                                <XCircle className="size-3.5 mr-1" aria-hidden="true" />
                                {t.teamRevokeBtn || 'Revoke'}
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </tbody>
                </table>
              </TableScrollRegion>
            )}
          </Card>
        )}
      </div>

      {/* Generate Invitation Link Modal */}
      <Dialog
        open={inviteOpen}
        onOpenChange={(open) => {
          if (!open && !creatingInvite) {
            setInviteOpen(false);
            setInviteError(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t.teamGenerateInvite || 'Generate One-Time Invitation Link'}</DialogTitle>
            <DialogDescription>
              {t.teamGenerateInviteDesc ||
                'Create a secure one-time link to invite a collaborator to this workspace.'}
            </DialogDescription>
          </DialogHeader>

          {generatedLink ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 space-y-2.5">
                <p className="text-xs font-medium text-foreground">
                  {t.teamCopyOnceWarning ||
                    'Copy this one-time link now. For security, it will not be shown again and can only be used once.'}
                </p>
                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    value={generatedLink}
                    className="h-9 font-mono text-xs bg-background"
                  />
                  <Button type="button" variant="secondary" onClick={handleCopyLink} className="shrink-0 h-9">
                    {copiedLink ? (
                      <>
                        <Check className="size-3.5 mr-1.5" aria-hidden="true" />
                        {t.copied || 'Copied'}
                      </>
                    ) : (
                      <>
                        <Copy className="size-3.5 mr-1.5" aria-hidden="true" />
                        {t.copy || 'Copy'}
                      </>
                    )}
                  </Button>
                </div>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setGeneratedLink(null);
                    setCopiedLink(false);
                  }}
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>{t.teamGenerateAnotherBtn || 'Generate another'}</span>
                </Button>
                <Button type="button" onClick={() => setInviteOpen(false)}>
                  {t.teamDoneBtn || 'Done'}
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={handleCreateInvite} className="space-y-4">
              {inviteError && (
                <Alert variant="destructive">
                  <AlertDescription className="text-xs">{inviteError}</AlertDescription>
                </Alert>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="team-invite-email" className="text-xs">
                  {t.teamInviteEmailOptional || 'Target email (optional)'}
                </Label>
                <Input
                  id="team-invite-email"
                  type="email"
                  autoFocus
                  placeholder={t.teamInviteEmailPh || 'Leave blank for an open one-time link'}
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="team-invite-role" className="text-xs">
                    {t.teamRoleLabel || 'Role'}
                  </Label>
                  <Select
                    value={inviteRole}
                    onValueChange={(v) => setInviteRole(v === 'admin' ? 'admin' : 'member')}
                  >
                    <SelectTrigger id="team-invite-role">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="member">{t.roleMember || 'Member'}</SelectItem>
                      {isOwner && <SelectItem value="admin">{t.roleAdmin || 'Admin'}</SelectItem>}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="team-invite-days" className="text-xs">
                    {t.teamExpiresDays || 'Expires (days)'}
                  </Label>
                  <Input
                    id="team-invite-days"
                    type="number"
                    min={1}
                    max={30}
                    value={expiresInDays}
                    onChange={(e) => setExpiresInDays(e.target.value)}
                  />
                </div>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setInviteOpen(false)}
                  disabled={creatingInvite}
                >
                  {t.cancel || 'Cancel'}
                </Button>
                <Button type="submit" disabled={creatingInvite}>
                  {creatingInvite ? (
                    <Spinner size="xs" decorative />
                  ) : (
                    <Link2 className="size-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {creatingInvite ? t.saving || 'Generating...' : t.teamGenerateBtn || 'Generate'}
                  </span>
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(memberToRemove)} onOpenChange={(o) => !o && setMemberToRemove(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.teamRemoveConfirmTitle || 'Remove member?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {t.teamRemoveConfirmDesc ||
                'This user will immediately lose access to this workspace and all active sessions will be invalidated.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removingMember}>
              {t.cancel || 'Cancel'}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={removingMember}
              onClick={confirmRemoveMember}
              className={buttonVariants({ variant: 'destructive' })}
            >
              {removingMember && <Spinner size="xs" decorative />}
              <span>{removingMember ? t.deleting || 'Removing...' : t.teamRemoveBtn || 'Remove'}</span>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
