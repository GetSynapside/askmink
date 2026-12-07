import {
  useEffect,
  useState,
} from 'react';
import {
  Building2,
  CheckCircle2,
  Copy,
  Globe,
  KeyRound,
  Plus,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useCachedQuery } from '@/lib/query-cache';
import {
  Alert,
  AlertDescription,
} from '@/components/ui/alert';
import {
  Avatar,
  AvatarFallback,
} from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  BackgroundSyncIndicator,
  Skeleton,
} from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';

export function AccountSettingsView({
  t,
  onAccountUpdated,
}: {
  t?: Record<string, string>;
  onAccountUpdated: () => Promise<void> | void;
}) {
  const {
    data: settingsData,
    isLoading: loading,
    isValidating,
    error: queryError,
    setData,
  } = useCachedQuery<{ settings: { allowedDomains?: string[] } }>('account/settings', () =>
    apiRequest<{ settings: { allowedDomains?: string[] } }>('/api/account/settings')
  );

  const serverDomains = Array.isArray(settingsData?.settings?.allowedDomains)
    ? settingsData!.settings.allowedDomains
    : [];
  const serverDomainsText = serverDomains.join('\n');

  const [domainsText, setDomainsText] = useState(serverDomainsText);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!dirty && settingsData) {
      setDomainsText(serverDomainsText);
    }
  }, [serverDomainsText, dirty, settingsData]);

  useEffect(() => {
    if (queryError) {
      setNotice({ type: 'err', text: queryError.message });
    }
  }, [queryError]);

  useEffect(() => {
    if (!notice || notice.type !== 'ok') return;
    const timer = window.setTimeout(() => {
      setNotice(null);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!justSaved) return;
    const timer = window.setTimeout(() => {
      setJustSaved(false);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [justSaved]);

  const parsedDomains = domainsText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  async function handleSaveDomains(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setNotice(null);
    setJustSaved(false);
    try {
      const res = await apiRequest<{ settings: { allowedDomains: string[] } }>(
        '/api/account/settings',
        {
          method: 'PATCH',
          body: { allowedDomains: parsedDomains },
        }
      );
      const nextDomains = res.settings?.allowedDomains || [];
      setData({ settings: { allowedDomains: nextDomains } });
      setDomainsText(nextDomains.join('\n'));
      setDirty(false);
      setNotice({
        type: 'ok',
        text: t?.globalDomainsSavedMsg || 'Allowed domains updated globally for all agents.',
      });
      setJustSaved(true);
      void Promise.resolve(onAccountUpdated()).catch(() => undefined);
    } catch (err) {
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-enter flex-1 overflow-y-auto sidebar-scroll p-5 lg:p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-foreground tracking-tight">
              {t?.accountSettingsTitle || 'Account Settings'}
            </h1>
            <p className="text-xs text-muted-foreground mt-1">
              {t?.accountSettingsSubtitle ||
                'Manage global settings applied to all agents in your account.'}
            </p>
          </div>
          <BackgroundSyncIndicator active={isValidating && !loading} label={t?.syncing} />
        </div>

        {notice && (
          <Alert
            variant={notice.type === 'ok' ? 'success' : 'destructive'}
            role={notice.type === 'err' ? 'alert' : 'status'}
            className="flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2 min-w-0">
              {notice.type === 'ok' && (
                <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
              )}
              <AlertDescription className="font-medium">{notice.text}</AlertDescription>
            </div>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label={t?.closeNotice || 'Dismiss notice'}
              className="shrink-0 rounded-md p-1 opacity-70 hover:opacity-100 hover:bg-black/5 transition cursor-pointer"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </Alert>
        )}

        <Card className="p-5">
          {loading ? (
            <div className="space-y-4" aria-busy="true">
              <span className="sr-only">{t?.loadingSection || 'Loading settings...'}</span>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 flex-1">
                  <Skeleton className="size-8 rounded-lg shrink-0" />
                  <div className="space-y-1.5 flex-1">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-3 w-72 max-w-full" />
                  </div>
                </div>
                <Skeleton className="h-5 w-7 rounded-full shrink-0" />
              </div>
              <Skeleton className="h-32 w-full rounded-lg" />
              <div className="flex justify-end">
                <Skeleton className="h-8 w-28 rounded-md" />
              </div>
            </div>
          ) : (
            <form onSubmit={handleSaveDomains} className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    className="size-8 rounded-lg bg-secondary text-secondary-foreground flex items-center justify-center shrink-0 mt-0.5"
                    aria-hidden="true"
                  >
                    <Globe className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <Label
                      htmlFor="account-allowed-domains"
                      className="text-sm font-semibold text-foreground"
                    >
                      {t?.globalDomainsTitle || 'Allowed Domains'}
                    </Label>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {t?.globalDomainsSubtitle ||
                        'Authorized origins allowed to embed any agent in this account (one per line).'}
                    </p>
                  </div>
                </div>
                <Badge variant="secondary" className="shrink-0 tabular-nums">
                  {parsedDomains.length}
                </Badge>
              </div>

              <div className="space-y-1.5">
                <Textarea
                  id="account-allowed-domains"
                  name="allowed_domains"
                  rows={6}
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={'https://seusite.com.br\nhttp://localhost:5173'}
                  value={domainsText}
                  onChange={(e) => {
                    setDomainsText(e.target.value);
                    setDirty(true);
                    setJustSaved(false);
                  }}
                  aria-describedby="account-allowed-domains-hint"
                  className="font-mono text-xs leading-relaxed"
                />
                <p id="account-allowed-domains-hint" className="text-[11px] text-muted-foreground">
                  {t?.globalDomainsHint ||
                    'Example: https://yourdomain.com (include protocol http:// or https://).'}
                </p>
              </div>

              <div className="flex justify-end">
                <Button type="submit" disabled={saving}>
                  {saving ? (
                    <Spinner size="xs" decorative />
                  ) : (
                    justSaved && <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {saving
                      ? t?.saving || 'Saving...'
                      : justSaved
                        ? t?.savedShort || 'Saved!'
                        : t?.byokSaveDomains || 'Save Domains'}
                  </span>
                </Button>
              </div>
            </form>
          )}
        </Card>

        <ApiKeysCard t={t} />
      </div>
    </div>
  );
}

function ApiKeysCard({ t }: { t?: Record<string, string> }) {
  const {
    data: keysData,
    isLoading,
    refresh,
  } = useCachedQuery<{ items: any[] }>('api-keys', () =>
    apiRequest<{ items: any[] }>('/api/api-keys')
  );
  const items = keysData?.items || [];
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createdKeyOnce, setCreatedKeyOnce] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreateKey(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || creating) return;
    setCreating(true);
    setError(null);
    try {
      const res = await apiRequest<{ item: any; apiKeyOnce: string }>('/api/api-keys', {
        method: 'POST',
        body: { name: name.trim(), scopes: ['chat', 'read', 'mcp'] },
      });
      setCreatedKeyOnce(res.apiKeyOnce);
      setName('');
      await refresh().catch(() => undefined);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreating(false);
    }
  }

  return (
    <Card className="p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <KeyRound className="size-4 text-primary" aria-hidden="true" />
            <span>{t?.apiKeysTitle || 'Headless API Keys & MCP Server'}</span>
          </h2>
          <p className="text-xs text-muted-foreground mt-1">
            {t?.apiKeysSubtitle ||
              'Use Bearer amk_... keys for /api/v1/* Headless endpoints and /api/mcp (Model Context Protocol).'}
          </p>
        </div>
        <a
          href="/api/openapi.json"
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-medium text-primary hover:underline shrink-0"
        >
          OpenAPI 3.1
        </a>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {createdKeyOnce && (
        <Alert variant="success" className="space-y-2">
          <AlertDescription className="text-xs font-medium">
            Copy this API key now — it will not be shown again:
          </AlertDescription>
          <div className="flex items-center gap-2">
            <code className="flex-1 rounded bg-background/80 px-2.5 py-1.5 font-mono text-xs border border-border break-all">
              {createdKeyOnce}
            </code>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                void navigator.clipboard.writeText(createdKeyOnce);
                setCopiedKey(true);
                setTimeout(() => setCopiedKey(false), 1500);
              }}
            >
              {copiedKey ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </Alert>
      )}

      <form onSubmit={handleCreateKey} className="flex flex-col sm:flex-row gap-2">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Production Backend / Claude MCP"
          maxLength={100}
          className="flex-1"
        />
        <Button type="submit" disabled={creating || name.trim().length < 2}>
          {creating && <Spinner size="xs" decorative />}
          <span>Create API Key</span>
        </Button>
      </form>

      {isLoading ? (
        <Skeleton className="h-16 w-full rounded-lg" />
      ) : items.length === 0 ? (
        <p className="text-xs text-muted-foreground">No active API keys yet.</p>
      ) : (
        <div className="divide-y divide-border rounded-lg border border-border">
          {items.map((k: any) => (
            <div key={k.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <div className="font-medium text-foreground truncate">{k.name}</div>
                <div className="text-[11px] text-muted-foreground font-mono">
                  {k.keyPrefix}•••••••• · {(k.scopes || []).join(', ')}
                </div>
              </div>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={`Revoke ${k.name}`}
                onClick={async () => {
                  await apiRequest(`/api/api-keys/${k.id}`, { method: 'DELETE' });
                  await refresh().catch(() => undefined);
                }}
                className="text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function AccountProfileView({
  t,
  onProfileUpdated,
  onNavigateToByok,
  onLogout,
}: {
  t?: Record<string, string>;
  onProfileUpdated?: (profile: { name: string }) => void;
  onNavigateToByok?: () => void;
  onLogout?: () => void;
}) {
  const {
    data: profileData,
    isLoading: loading,
    isValidating,
    error: queryError,
    setData,
  } = useCachedQuery<{ profile: any }>('account/profile', () =>
    apiRequest<{ profile: any }>('/api/account/profile')
  );
  const profile = profileData?.profile ?? null;

  const [name, setName] = useState(profile?.name || '');
  const [profileDirty, setProfileDirty] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPw, setSavingPw] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!profileDirty && profile) {
      setName(profile.name || '');
    }
  }, [profile?.name, profileDirty, profile]);

  useEffect(() => {
    if (queryError) {
      setNotice({ type: 'err', text: queryError.message });
    }
  }, [queryError]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (savingProfile) return;
    setSavingProfile(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ profile: any }>('/api/account/profile', {
        method: 'PATCH',
        body: {
          name: name.trim(),
        },
      });
      setData((prev) => ({ profile: { ...(prev?.profile || {}), ...res.profile } }));
      setProfileDirty(false);
      onProfileUpdated?.({ name: res.profile.name });
      setNotice({ type: 'ok', text: t?.profileSavedMsg || 'Profile updated successfully.' });
    } catch (err) {
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (savingPw) return;
    setSavingPw(true);
    setNotice(null);
    try {
      await apiRequest('/api/account/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setNotice({ type: 'ok', text: t?.profilePwUpdatedMsg || 'Password updated successfully.' });
    } catch (err) {
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setSavingPw(false);
    }
  }

  return (
    <div className="page-enter flex-1 overflow-y-auto sidebar-scroll p-5 lg:p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl font-semibold text-foreground tracking-tight">
                {t?.profileTitle || 'Account Profile'}
              </h1>
              <BackgroundSyncIndicator active={isValidating && !loading} label={t?.syncing} />
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {t?.profileSubtitle ||
                'Manage your personal details, workspace name, and account security.'}
            </p>
          </div>
        </div>

        {notice && (
          <Alert variant={notice.type === 'ok' ? 'success' : 'destructive'}>
            <AlertDescription>{notice.text}</AlertDescription>
          </Alert>
        )}

        {/* Summary Header Card */}
        {loading ? (
          <>
            <Card className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4" aria-busy="true">
              <span className="sr-only">{t?.loadingSection || 'Loading profile...'}</span>
              <div className="flex items-center gap-3.5 min-w-0">
                <Skeleton className="size-12 rounded-full shrink-0" />
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-3 w-48" />
                </div>
              </div>
              <div className="flex flex-wrap gap-5">
                <Skeleton className="h-8 w-16" />
                <Skeleton className="h-8 w-20" />
                <Skeleton className="h-8 w-16" />
              </div>
            </Card>
            <Card className="p-5 space-y-4" aria-busy="true">
              <Skeleton className="h-4 w-32" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-8 w-28" />
            </Card>
          </>
        ) : (
          <>
            <Card className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <Avatar className="size-12">
                  <AvatarFallback className="bg-primary text-primary-foreground text-base font-semibold">
                    {(profile?.name || 'U').slice(0, 1).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-foreground truncate">
                    {profile?.name || '—'}
                  </div>
                  <div className="text-xs text-muted-foreground truncate">
                    {profile?.email || '—'}
                  </div>
                </div>
              </div>

              <dl className="flex flex-wrap gap-5 text-xs">
                <div>
                  <dt className="text-[11px] text-muted-foreground">
                    {t?.profileRoleLabel || 'Role'}
                  </dt>
                  <dd className="font-semibold text-foreground uppercase mt-0.5">
                    {profile?.role || 'owner'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-muted-foreground">
                    {t?.profileAuthMethodLabel || 'Authentication'}
                  </dt>
                  <dd className="font-semibold text-foreground uppercase mt-0.5">
                    {profile?.authProvider || 'local'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-muted-foreground">
                    {t?.profileAgentsCountLabel || 'Active agents'}
                  </dt>
                  <dd className="font-semibold text-foreground tabular-nums mt-0.5">
                    {profile?.agentsCount ?? 0}
                  </dd>
                </div>
              </dl>
            </Card>

            {/* Personal & Workspace Form */}
            <Card className="p-5">
              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="flex items-center gap-2">
                  <User className="size-4 text-muted-foreground" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-foreground">
                    {t?.profileTitle || 'Account Profile'}
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <Label htmlFor="profile-name">{t?.profileNameLabel || 'Full name'}</Label>
                    <Input
                      id="profile-name"
                      required
                      minLength={2}
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        setProfileDirty(true);
                      }}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="profile-email">{t?.profileEmailLabel || 'Email address'}</Label>
                    <Input
                      id="profile-email"
                      readOnly
                      value={profile?.email || ''}
                      className="bg-muted text-muted-foreground"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <Button type="submit" disabled={savingProfile}>
                    {savingProfile && <Spinner size="xs" decorative />}
                    <span>
                      {savingProfile ? t?.saving || 'Saving...' : t?.profileSaveBtn || 'Save Profile'}
                    </span>
                  </Button>

                  {onLogout && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={onLogout}
                      className="text-destructive hover:text-destructive hover:bg-destructive/10"
                    >
                      {t?.logout || 'Sign out'}
                    </Button>
                  )}
                </div>
              </form>
            </Card>
          </>
        )}

        {/* Change Password */}
        {!loading && profile?.authProvider === 'local' && (
          <Card className="p-5">
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-muted-foreground" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    {t?.profileSecurityTitle || 'Change Password'}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {t?.profileSecuritySubtitle || 'Use at least 8 characters (12+ recommended).'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="profile-curr-pw">
                    {t?.profileCurrentPw || 'Current password'}
                  </Label>
                  <Input
                    id="profile-curr-pw"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="profile-new-pw">{t?.profileNewPw || 'New password'}</Label>
                  <Input
                    id="profile-new-pw"
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                </div>
              </div>

              <Button type="submit" disabled={savingPw}>
                {savingPw && <Spinner size="xs" decorative />}
                <span>
                  {savingPw ? t?.saving || 'Saving...' : t?.profileUpdatePwBtn || 'Update Password'}
                </span>
              </Button>
            </form>
          </Card>
        )}
      </div>
    </div>
  );
}

export function AccountWorkspaceView({
  appMode = 'self-hosted',
  isPlus = false,
  t,
  onNavigate,
  onWorkspaceUpdated,
  onAccountUpdated,
}: {
  appMode?: 'self-hosted' | 'cloud';
  isPlus?: boolean;
  t?: Record<string, string>;
  onNavigate?: (tab: string) => void;
  onWorkspaceUpdated?: (workspace: { id: string; name: string }) => void;
  onAccountUpdated?: () => Promise<void> | void;
}) {
  const {
    data,
    isLoading: loading,
    isValidating,
    error: queryError,
    setData,
  } = useCachedQuery<{
    workspace: {
      id: string;
      name: string;
      role: string;
      mode: 'cloud' | 'self-hosted';
      isPlus: boolean;
      plan: 'free' | 'plus' | 'self-hosted';
    };
  }>('account/workspace', () => apiRequest('/api/account/workspace'));

  const {
    data: settingsData,
    isLoading: settingsLoading,
    setData: setSettingsData,
  } = useCachedQuery<{ settings: { allowedDomains?: string[] } }>('account/settings', () =>
    apiRequest<{ settings: { allowedDomains?: string[] } }>('/api/account/settings')
  );

  const serverDomains = Array.isArray(settingsData?.settings?.allowedDomains)
    ? settingsData!.settings.allowedDomains
    : [];
  const serverDomainsText = serverDomains.join('\n');

  const workspace = data?.workspace ?? null;
  const [name, setName] = useState(workspace?.name || '');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [domainsText, setDomainsText] = useState(serverDomainsText);
  const [domainsDirty, setDomainsDirty] = useState(false);
  const [savingDomains, setSavingDomains] = useState(false);
  const [justSavedDomains, setJustSavedDomains] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!dirty && workspace) {
      setName(workspace.name || '');
    }
  }, [workspace?.name, dirty, workspace]);

  useEffect(() => {
    if (!domainsDirty && settingsData) {
      setDomainsText(serverDomainsText);
    }
  }, [serverDomainsText, domainsDirty, settingsData]);

  useEffect(() => {
    if (queryError) {
      setNotice({ type: 'err', text: queryError.message });
    }
  }, [queryError]);

  const parsedDomains = domainsText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  async function handleSaveDomains(e: React.FormEvent) {
    e.preventDefault();
    if (savingDomains) return;
    setSavingDomains(true);
    setNotice(null);
    setJustSavedDomains(false);
    try {
      const res = await apiRequest<{ settings: { allowedDomains: string[] } }>(
        '/api/account/settings',
        {
          method: 'PATCH',
          body: { allowedDomains: parsedDomains },
        }
      );
      const nextDomains = res.settings?.allowedDomains || [];
      setSettingsData({ settings: { allowedDomains: nextDomains } });
      setDomainsText(nextDomains.join('\n'));
      setDomainsDirty(false);
      setNotice({
        type: 'ok',
        text: t?.globalDomainsSavedMsg || 'Allowed domains updated globally for all agents.',
      });
      setJustSavedDomains(true);
      void Promise.resolve(onAccountUpdated?.()).catch(() => undefined);
    } catch (err) {
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setSavingDomains(false);
    }
  }

  const canEdit = workspace?.role === 'owner' || workspace?.role === 'admin';
  const effectiveMode = workspace?.mode ?? appMode;
  const effectiveIsPlus = workspace ? workspace.isPlus : isPlus;
  const effectivePlan =
    workspace?.plan ?? (effectiveMode !== 'cloud' ? 'self-hosted' : effectiveIsPlus ? 'plus' : 'free');

  async function handleSaveWorkspace(e: React.FormEvent) {
    e.preventDefault();
    if (saving || !canEdit) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await apiRequest<{
        workspace: {
          id: string;
          name: string;
          role: string;
          mode: 'cloud' | 'self-hosted';
          isPlus: boolean;
          plan: 'free' | 'plus' | 'self-hosted';
        };
      }>('/api/account/workspace', {
        method: 'PATCH',
        body: { name: name.trim() },
      });
      setData({ workspace: res.workspace });
      setDirty(false);
      onWorkspaceUpdated?.({ id: res.workspace.id, name: res.workspace.name });
      setNotice({ type: 'ok', text: t?.workspaceSavedMsg || 'Workspace updated successfully.' });
    } catch (err) {
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-enter flex-1 overflow-y-auto sidebar-scroll p-5 lg:p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl font-semibold text-foreground tracking-tight">
              {t?.workspaceSettingsTitle || 'Workspace Settings'}
            </h1>
            <BackgroundSyncIndicator active={isValidating && !loading} label={t?.syncing} />
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {t?.workspaceSettingsSubtitle ||
              'Manage the active workspace name and view its current plan.'}
          </p>
        </div>

        {notice && (
          <Alert variant={notice.type === 'ok' ? 'success' : 'destructive'}>
            <AlertDescription>{notice.text}</AlertDescription>
          </Alert>
        )}

        {loading ? (
          <Card className="p-5 space-y-4" aria-busy="true">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-8 w-32" />
          </Card>
        ) : (
          <Card className="p-5 space-y-5">
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-border">
              <div className="flex items-center gap-2.5 min-w-0">
                <Building2 className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-xs text-muted-foreground">
                    {t?.workspaceCurrentPlanLabel || 'Current plan'}
                  </div>
                  <div className="mt-1 flex items-center gap-2 flex-wrap">
                    {effectivePlan === 'self-hosted' ? (
                      <Badge variant="success">
                        {t?.planSelfHostedBadge || 'Self-hosted'}
                      </Badge>
                    ) : effectivePlan === 'plus' ? (
                      <Badge variant="default" className="gap-1">
                        <Sparkles className="size-3" aria-hidden="true" />
                        <span>{t?.planPlusBadge || 'Plus plan'}</span>
                      </Badge>
                    ) : (
                      <Badge variant="secondary">{t?.planFreeBadge || 'Free plan'}</Badge>
                    )}
                  </div>
                </div>
              </div>

              {effectiveMode === 'cloud' && onNavigate && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onNavigate('account/quota')}
                >
                  <span>{t?.quotaViewDetails || 'View quota'}</span>
                </Button>
              )}
            </div>

            <form onSubmit={handleSaveWorkspace} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="workspace-settings-name">
                  {t?.workspaceNameLabel || t?.profileWorkspaceLabel || 'Workspace name'}
                </Label>
                <Input
                  id="workspace-settings-name"
                  required
                  minLength={2}
                  maxLength={100}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setDirty(true);
                  }}
                  disabled={!canEdit}
                />
              </div>

              {canEdit && (
                <Button type="submit" disabled={saving}>
                  {saving && <Spinner size="xs" decorative />}
                  <span>
                    {saving
                      ? t?.saving || 'Saving...'
                      : t?.workspaceSaveBtn || 'Save Workspace'}
                  </span>
                </Button>
              )}
            </form>
          </Card>
        )}

        {/* Allowed Domains */}
        <Card className="p-5">
          {settingsLoading ? (
            <div className="space-y-4" aria-busy="true">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-28 w-full rounded-lg" />
              <div className="flex justify-end">
                <Skeleton className="h-8 w-28 rounded-md" />
              </div>
            </div>
          ) : (
            <form onSubmit={handleSaveDomains} className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    className="size-8 rounded-lg bg-secondary text-secondary-foreground flex items-center justify-center shrink-0 mt-0.5"
                    aria-hidden="true"
                  >
                    <Globe className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <Label
                      htmlFor="account-allowed-domains"
                      className="text-sm font-semibold text-foreground"
                    >
                      {t?.globalDomainsTitle || 'Allowed Domains'}
                    </Label>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {t?.globalDomainsSubtitle ||
                        'Authorized origins allowed to embed any agent in this account (one per line).'}
                    </p>
                  </div>
                </div>
                <Badge variant="secondary" className="shrink-0 tabular-nums">
                  {parsedDomains.length}
                </Badge>
              </div>

              <div className="space-y-1.5">
                <Textarea
                  id="account-allowed-domains"
                  name="allowed_domains"
                  rows={5}
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={'https://seusite.com.br\nhttp://localhost:5173'}
                  value={domainsText}
                  onChange={(e) => {
                    setDomainsText(e.target.value);
                    setDomainsDirty(true);
                    setJustSavedDomains(false);
                  }}
                  aria-describedby="account-allowed-domains-hint"
                  className="font-mono text-xs leading-relaxed"
                />
                <p id="account-allowed-domains-hint" className="text-[11px] text-muted-foreground">
                  {t?.globalDomainsHint ||
                    'Example: https://yourdomain.com (include protocol http:// or https://).'}
                </p>
              </div>

              <div className="flex justify-end">
                <Button type="submit" disabled={savingDomains}>
                  {savingDomains ? (
                    <Spinner size="xs" decorative />
                  ) : (
                    justSavedDomains && <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {savingDomains
                      ? t?.saving || 'Saving...'
                      : justSavedDomains
                        ? t?.savedShort || 'Saved!'
                        : t?.byokSaveDomains || 'Save Domains'}
                  </span>
                </Button>
              </div>
            </form>
          )}
        </Card>

        <ApiKeysCard t={t} />
      </div>
    </div>
  );
}
