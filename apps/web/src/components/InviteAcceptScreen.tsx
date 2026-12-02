import { useEffect, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, Globe, Mail, ShieldAlert, UserPlus } from 'lucide-react';
import { SignIn, SignUp } from '@clerk/clerk-react';
import type { SupportedLanguage } from '@askmink/shared';
import { apiRequest, setActiveWorkspaceId, type WorkspaceSummary } from '@/lib/api';
import { useCloudAuth } from '@/components/CloudAuthBridge';
import { AskminkLogo } from '@/components/AskminkLogo';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface InvitePreview {
  valid: boolean;
  reason?: string;
  workspaceName?: string;
  role?: 'admin' | 'member';
  emailRestricted?: boolean;
  email?: string | null;
  maskedEmail?: string | null;
  expiresAt?: string;
  mode?: 'self-hosted' | 'cloud';
}

interface InviteAcceptScreenProps {
  token: string;
  appMode: 'self-hosted' | 'cloud';
  lang: SupportedLanguage;
  onChangeLang: (lang: SupportedLanguage) => void;
  t: Record<string, string>;
  onAccepted: (user: any, workspaces: WorkspaceSummary[]) => void;
  onBackToLogin: () => void;
}

export function InviteAcceptScreen({
  token,
  appMode,
  lang,
  onChangeLang,
  t,
  onAccepted,
  onBackToLogin,
}: InviteAcceptScreenProps) {
  const cloudAuth = useCloudAuth();
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [clerkTab, setClerkTab] = useState<'signup' | 'login'>('signup');

  // Self-hosted registration fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    apiRequest<InvitePreview>('/api/invitations/preview', {
      method: 'POST',
      body: { token },
    })
      .then((res) => {
        if (cancelled) return;
        setPreview(res);
        if (res.email) {
          setEmail(res.email);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setPreview({ valid: false, reason: 'invalid' });
        setError((err as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleAcceptLocal(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest<{ user: any; workspaces: WorkspaceSummary[] }>(
        '/api/invitations/accept',
        {
          method: 'POST',
          body: { token, name, email, password },
        }
      );
      setActiveWorkspaceId(res.user.workspaceId);
      onAccepted(res.user, res.workspaces || []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleAcceptCloud() {
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest<{ user: any; workspaces: WorkspaceSummary[] }>(
        '/api/invitations/accept',
        {
          method: 'POST',
          body: { token },
        }
      );
      setActiveWorkspaceId(res.user.workspaceId);
      onAccepted(res.user, res.workspaces || []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function reasonMessage(reason?: string): string {
    switch (reason) {
      case 'used':
        return t.inviteErrUsed || 'This one-time invitation link has already been used.';
      case 'expired':
        return t.inviteErrExpired || 'This invitation link has expired.';
      case 'revoked':
        return t.inviteErrRevoked || 'This invitation link was revoked by an administrator.';
      default:
        return t.inviteErrInvalid || 'This invitation link is invalid or does not exist.';
    }
  }

  if (appMode === 'cloud' && !loading && preview?.valid && cloudAuth.isLoaded && !cloudAuth.isSignedIn) {
    return (
      <div className="min-h-screen relative overflow-hidden bg-background flex flex-col items-center justify-center px-4 py-8">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-56 mesh-banner opacity-60 [mask-image:linear-gradient(to_bottom,black_25%,transparent)]"
          aria-hidden="true"
        />

        <main className="relative z-10 w-full max-w-[400px] flex flex-col space-y-3.5">
          <header className="w-full flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div
                className="size-8 rounded-xl bg-white border border-border/70 flex items-center justify-center shadow-xs overflow-hidden"
                aria-hidden="true"
              >
                <AskminkLogo className="size-7" />
              </div>
              <span className="text-base font-semibold text-foreground tracking-tight">Askmink</span>
            </div>

            <div
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/90 backdrop-blur-sm border border-border/70 shadow-xs"
              role="group"
              aria-label={t.language}
            >
              <Globe className="size-3.5 text-slate-600 ml-1.5 mr-0.5" aria-hidden="true" />
              {(['en', 'pt', 'es'] as SupportedLanguage[]).map((code) => (
                <Button
                  key={code}
                  type="button"
                  size="xs"
                  variant={lang === code ? 'default' : 'ghost'}
                  onClick={() => onChangeLang(code)}
                  aria-pressed={lang === code}
                  className={
                    lang === code
                      ? 'h-6 px-2.5 text-[11px] font-semibold uppercase rounded-lg bg-slate-900 text-white shadow-xs hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/25'
                      : 'h-6 px-2.5 text-[11px] font-semibold uppercase rounded-lg text-slate-700 hover:bg-slate-100 hover:text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/25'
                  }
                >
                  {code}
                </Button>
              ))}
            </div>
          </header>

          <div className="w-full rounded-2xl border border-border/70 bg-white/90 backdrop-blur-sm px-4 py-3 shadow-xs space-y-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <UserPlus className="size-4 text-primary shrink-0" aria-hidden="true" />
                <span className="text-sm font-semibold text-foreground truncate">
                  {preview.workspaceName}
                </span>
              </div>
              <Badge variant="secondary" className="uppercase text-[10px]">
                {preview.role}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {t.inviteSignInClerkPrompt ||
                'Sign in or create an account to accept this invitation.'}
            </p>
            {preview.emailRestricted && preview.maskedEmail && (
              <div className="flex items-center gap-1.5 text-xs text-foreground/80 pt-0.5">
                <Mail className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                <span>
                  {t.inviteRestrictedTo || 'Restricted to'}:{' '}
                  <strong className="font-medium">{preview.maskedEmail}</strong>
                </span>
              </div>
            )}
          </div>

          <div
            role="tablist"
            aria-label="Authentication mode"
            className="w-full grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/80 border border-slate-300/70"
          >
            {(['signup', 'login'] as const).map((tabKey) => {
              const active = clerkTab === tabKey;
              return (
                <button
                  key={tabKey}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setClerkTab(tabKey)}
                  className={
                    active
                      ? 'h-8 rounded-lg bg-slate-900 text-white text-xs font-semibold shadow-xs transition cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/30'
                      : 'h-8 rounded-lg text-slate-700 hover:text-slate-950 hover:bg-white/60 text-xs font-medium transition cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/30'
                  }
                >
                  {tabKey === 'login' ? t.signIn : t.signUp}
                </button>
              );
            })}
          </div>

          <div className="w-full flex justify-center">
            {clerkTab === 'signup' ? (
              <SignUp
                routing="virtual"
                appearance={{
                  variables: { borderRadius: '0.875rem' },
                  elements: {
                    rootBox: 'w-full',
                    cardBox: 'w-full shadow-md border border-border/70 rounded-2xl',
                  },
                }}
              />
            ) : (
              <SignIn
                routing="virtual"
                appearance={{
                  variables: { borderRadius: '0.875rem' },
                  elements: {
                    rootBox: 'w-full',
                    cardBox: 'w-full shadow-md border border-border/70 rounded-2xl',
                  },
                }}
              />
            )}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6">
      <Card className="w-full max-w-md rounded-2xl shadow-sm overflow-hidden">
        <div className="mesh-banner p-6 border-b border-border">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className="size-10 rounded-xl bg-white border border-border/60 flex items-center justify-center shadow-sm shrink-0 overflow-hidden"
                aria-hidden="true"
              >
                <AskminkLogo className="size-9" />
              </div>
              <div>
                <h1 className="text-lg font-semibold text-foreground tracking-tight">Askmink</h1>
                <p className="text-xs text-foreground/75">
                  {t.inviteTitle || 'Workspace Invitation'}
                </p>
              </div>
            </div>

            <div
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/95 border border-border/80 shadow-xs shrink-0"
              role="group"
              aria-label={t.language}
            >
              <Globe className="size-3.5 text-slate-600 ml-1.5 mr-0.5" aria-hidden="true" />
              {(['en', 'pt', 'es'] as SupportedLanguage[]).map((code) => (
                <Button
                  key={code}
                  type="button"
                  size="xs"
                  variant={lang === code ? 'default' : 'ghost'}
                  onClick={() => onChangeLang(code)}
                  aria-pressed={lang === code}
                  className={
                    lang === code
                      ? 'h-6 px-2.5 text-[11px] font-semibold uppercase rounded-lg bg-primary text-primary-foreground shadow-xs hover:bg-primary/90'
                      : 'h-6 px-2.5 text-[11px] font-semibold uppercase rounded-lg text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }
                >
                  {code}
                </Button>
              ))}
            </div>
          </div>
        </div>

        <CardContent className="p-6">
          {loading ? (
            <div className="py-8 text-center text-xs text-muted-foreground">
              {t.inviteValidating || 'Validating invitation link...'}
            </div>
          ) : !preview?.valid ? (
            <div className="space-y-4 text-center py-2">
              <div className="mx-auto size-11 rounded-full bg-destructive/10 text-destructive flex items-center justify-center">
                <ShieldAlert className="size-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-foreground">
                  {t.inviteUnavailableTitle || 'Invitation Unavailable'}
                </h2>
                <p className="text-xs text-muted-foreground">{reasonMessage(preview?.reason)}</p>
              </div>
              <Button type="button" variant="outline" className="w-full" onClick={onBackToLogin}>
                {t.inviteBackToLogin || 'Go to Sign In'}
              </Button>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <UserPlus className="size-4 text-primary shrink-0" aria-hidden="true" />
                    <span className="text-sm font-semibold text-foreground truncate">
                      {preview.workspaceName}
                    </span>
                  </div>
                  <Badge variant="secondary" className="uppercase text-[10px]">
                    {preview.role}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {t.inviteDescription ||
                    'You were invited to join this workspace. This link can only be used once.'}
                </p>
                {preview.emailRestricted && preview.maskedEmail && (
                  <div className="flex items-center gap-1.5 text-xs text-foreground/80 pt-1">
                    <Mail className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                    <span>
                      {t.inviteRestrictedTo || 'Restricted to'}:{' '}
                      <strong className="font-medium">{preview.maskedEmail}</strong>
                    </span>
                  </div>
                )}
              </div>

              {appMode === 'cloud' ? (
                <div className="space-y-4">
                  {!cloudAuth.isLoaded ? (
                    <div className="py-4 text-center text-xs text-muted-foreground">
                      {t.loadingApp || 'Loading...'}
                    </div>
                  ) : !cloudAuth.isSignedIn ? (
                    <>
                      <p className="text-xs text-muted-foreground text-center">
                        {t.inviteSignInClerkPrompt ||
                          'Sign in or create an account to accept this invitation.'}
                      </p>
                      <Tabs
                        value={clerkTab}
                        onValueChange={(v) => setClerkTab(v === 'login' ? 'login' : 'signup')}
                      >
                        <TabsList className="w-full">
                          <TabsTrigger value="signup">{t.signUp}</TabsTrigger>
                          <TabsTrigger value="login">{t.signIn}</TabsTrigger>
                        </TabsList>
                      </Tabs>
                      <div className="flex justify-center">
                        {clerkTab === 'signup' ? (
                          <SignUp
                            routing="virtual"
                            appearance={{
                              elements: {
                                rootBox: 'w-full',
                                cardBox: 'shadow-none w-full',
                                card: 'shadow-none border-0 p-0 bg-transparent',
                                header: 'hidden',
                                footer: 'hidden',
                              },
                            }}
                          />
                        ) : (
                          <SignIn
                            routing="virtual"
                            appearance={{
                              elements: {
                                rootBox: 'w-full',
                                cardBox: 'shadow-none w-full',
                                card: 'shadow-none border-0 p-0 bg-transparent',
                                header: 'hidden',
                                footer: 'hidden',
                              },
                            }}
                          />
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      {error && (
                        <Alert variant="destructive" role="alert">
                          <AlertDescription>{error}</AlertDescription>
                        </Alert>
                      )}
                      <Button
                        type="button"
                        size="lg"
                        disabled={busy}
                        onClick={handleAcceptCloud}
                        className="w-full"
                      >
                        <CheckCircle2 className="size-4 mr-1.5" aria-hidden="true" />
                        {busy
                          ? t.authPleaseWait || 'Please wait...'
                          : t.inviteAcceptBtn || 'Accept Invitation & Join Workspace'}
                      </Button>
                    </>
                  )}
                </div>
              ) : (
                <form onSubmit={handleAcceptLocal} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="invite-name">{t.authFullName}</Label>
                    <Input
                      id="invite-name"
                      name="name"
                      autoComplete="name"
                      className="h-9 text-sm"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                      minLength={2}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="invite-email">{t.authEmail}</Label>
                    <Input
                      id="invite-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      spellCheck={false}
                      className="h-9 text-sm"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={Boolean(preview.emailRestricted && preview.email)}
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="invite-password">
                      {t.authPassword}{' '}
                      <span className="text-muted-foreground font-normal">{t.authMinChars}</span>
                    </Label>
                    <div className="relative">
                      <Input
                        id="invite-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        className="h-9 text-sm pr-10"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        minLength={8}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={
                          showPassword
                            ? t.hidePassword || 'Hide password'
                            : t.showPassword || 'Show password'
                        }
                        aria-pressed={showPassword}
                        aria-controls="invite-password"
                        className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      >
                        {showPassword ? (
                          <EyeOff className="size-4" aria-hidden="true" />
                        ) : (
                          <Eye className="size-4" aria-hidden="true" />
                        )}
                      </Button>
                    </div>
                  </div>

                  {error && (
                    <Alert variant="destructive" role="alert">
                      <AlertDescription>{error}</AlertDescription>
                    </Alert>
                  )}

                  <Button type="submit" size="lg" disabled={busy} className="w-full">
                    {busy
                      ? t.authPleaseWait
                      : t.inviteCreateAccountBtn || 'Create Account & Join Workspace'}
                  </Button>
                </form>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
