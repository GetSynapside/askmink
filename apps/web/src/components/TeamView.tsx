import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  Shield,
  Trash2,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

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

export function TeamView({
  currentUser,
  t,
}: {
  currentUser: { userId: string; role: string; workspaceName?: string };
  t: Record<string, string>;
}) {
  const isOwner = currentUser.role === 'owner';
  const canManage = isOwner || currentUser.role === 'admin';

  const [members, setMembers] = useState<TeamMember[]>([]);
  const [invitations, setInvitations] = useState<WorkspaceInvitationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Invite form state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'member' | 'admin'>('member');
  const [expiresInDays, setExpiresInDays] = useState('7');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Remove member confirmation
  const [memberToRemove, setMemberToRemove] = useState<TeamMember | null>(null);
  const [removingMember, setRemovingMember] = useState(false);

  async function loadTeamData() {
    setLoading(true);
    try {
      const membersRes = await apiRequest<{ items: TeamMember[] }>('/api/team/members');
      setMembers(membersRes.items || []);
      if (canManage) {
        const invRes = await apiRequest<{ items: WorkspaceInvitationItem[] }>(
          '/api/team/invitations'
        );
        setInvitations(invRes.items || []);
      }
    } catch (err) {
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadTeamData();
  }, [currentUser.userId, currentUser.role]);

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    setCreatingInvite(true);
    setNotice(null);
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
      setInvitations((prev) => [res.invitation, ...prev]);
      setNotice({
        type: 'ok',
        text: t.teamInviteCreated || 'One-time invitation link generated.',
      });
    } catch (err) {
      setNotice({ type: 'err', text: (err as Error).message });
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
    try {
      await apiRequest(`/api/team/invitations/${invitationId}`, { method: 'DELETE' });
      setInvitations((prev) =>
        prev.map((inv) => (inv.id === invitationId ? { ...inv, status: 'revoked' } : inv))
      );
    } catch (err) {
      setNotice({ type: 'err', text: (err as Error).message });
    }
  }

  async function handleRoleChange(userId: string, nextRole: 'admin' | 'member') {
    setNotice(null);
    try {
      await apiRequest(`/api/team/members/${userId}/role`, {
        method: 'PATCH',
        body: { role: nextRole },
      });
      setMembers((prev) => prev.map((m) => (m.userId === userId ? { ...m, role: nextRole } : m)));
      setNotice({ type: 'ok', text: t.teamRoleUpdated || 'Member role updated.' });
    } catch (err) {
      setNotice({ type: 'err', text: (err as Error).message });
    }
  }

  async function confirmRemoveMember() {
    if (!memberToRemove || removingMember) return;
    setRemovingMember(true);
    setNotice(null);
    try {
      await apiRequest(`/api/team/members/${memberToRemove.userId}`, { method: 'DELETE' });
      setMembers((prev) => prev.filter((m) => m.userId !== memberToRemove.userId));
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

  function statusVariant(status: WorkspaceInvitationItem['status']): 'default' | 'secondary' | 'destructive' | 'outline' {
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

  return (
    <div className="flex-1 overflow-y-auto sidebar-scroll p-5 lg:p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-xl font-semibold text-foreground tracking-tight">
            {t.teamTitle || 'Team & Invitations'}
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            {t.teamSubtitle ||
              'Manage workspace members and generate one-time invitation links to add new users.'}
          </p>
        </div>

        {notice && (
          <Alert variant={notice.type === 'ok' ? 'success' : 'destructive'}>
            <AlertDescription>{notice.text}</AlertDescription>
          </Alert>
        )}

        {/* Generate One-Time Invite Link */}
        {canManage && (
          <Card className="p-5 space-y-4">
            <div className="flex items-center gap-2">
              <UserPlus className="size-4 text-primary" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-foreground">
                {t.teamGenerateInvite || 'Generate One-Time Invitation Link'}
              </h2>
            </div>

            <form onSubmit={handleCreateInvite} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-5 space-y-1.5">
                <Label htmlFor="team-invite-email" className="text-xs">
                  {t.teamInviteEmailOptional || 'Target email (optional)'}
                </Label>
                <Input
                  id="team-invite-email"
                  type="email"
                  placeholder={t.teamInviteEmailPh || 'Leave blank for an open one-time link'}
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  className="h-9 text-sm"
                />
              </div>

              <div className="sm:col-span-3 space-y-1.5">
                <Label htmlFor="team-invite-role" className="text-xs">
                  {t.teamRoleLabel || 'Role'}
                </Label>
                <Select
                  value={inviteRole}
                  onValueChange={(v) => setInviteRole(v === 'admin' ? 'admin' : 'member')}
                >
                  <SelectTrigger id="team-invite-role" className="h-9 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="member">{t.roleMember || 'Member'}</SelectItem>
                    {isOwner && <SelectItem value="admin">{t.roleAdmin || 'Admin'}</SelectItem>}
                  </SelectContent>
                </Select>
              </div>

              <div className="sm:col-span-2 space-y-1.5">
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
                  className="h-9 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <Button type="submit" disabled={creatingInvite} className="w-full h-9">
                  <Link2 className="size-3.5 mr-1.5" aria-hidden="true" />
                  {creatingInvite ? '...' : t.teamGenerateBtn || 'Generate'}
                </Button>
              </div>
            </form>

            {generatedLink && (
              <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 space-y-2">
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
            )}
          </Card>
        )}

        {/* Members Table */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="size-4 text-muted-foreground" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-foreground">
                {t.teamMembersHeading || 'Workspace Members'} ({members.length})
              </h2>
            </div>
          </div>

          {loading ? (
            <p className="text-xs text-muted-foreground py-4">{t.loadingApp || 'Loading...'}</p>
          ) : (
            <div className="rounded-lg border border-border overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.teamColMember || 'Member'}</TableHead>
                    <TableHead>{t.teamRoleLabel || 'Role'}</TableHead>
                    <TableHead>{t.teamColJoined || 'Joined'}</TableHead>
                    {canManage && <TableHead className="text-right">{t.actions || 'Actions'}</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {members.map((m) => {
                    const isSelf = m.userId === currentUser.userId;
                    const canRemove =
                      canManage &&
                      !isSelf &&
                      m.role !== 'owner' &&
                      (isOwner || m.role === 'member');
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
                            <Badge variant={m.role === 'owner' ? 'default' : 'secondary'} className="uppercase text-[10px]">
                              {m.role}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {new Date(m.joinedAt).toLocaleDateString()}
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
                </TableBody>
              </Table>
            </div>
          )}
        </Card>

        {/* Invitations History */}
        {canManage && (
          <Card className="p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Shield className="size-4 text-muted-foreground" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-foreground">
                {t.teamInvitationsHeading || 'Invitation Links'} ({invitations.length})
              </h2>
            </div>

            {invitations.length === 0 ? (
              <p className="text-xs text-muted-foreground py-2">
                {t.teamNoInvitations || 'No invitation links created yet.'}
              </p>
            ) : (
              <div className="rounded-lg border border-border overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t.teamColTarget || 'Target'}</TableHead>
                      <TableHead>{t.teamRoleLabel || 'Role'}</TableHead>
                      <TableHead>{t.status || 'Status'}</TableHead>
                      <TableHead>{t.teamColExpires || 'Expires'}</TableHead>
                      <TableHead className="text-right">{t.actions || 'Actions'}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {invitations.map((inv) => (
                      <TableRow key={inv.id}>
                        <TableCell className="text-xs">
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
                          <Badge variant={statusVariant(inv.status)} className="capitalize text-[10px]">
                            {inv.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {new Date(inv.expiresAt).toLocaleDateString()}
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
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>
        )}
      </div>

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
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {removingMember ? '...' : t.teamRemoveBtn || 'Remove'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
