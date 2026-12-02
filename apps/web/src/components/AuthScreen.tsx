import { useEffect, useState } from 'react';
import { Eye, EyeOff, Globe, ShieldCheck } from 'lucide-react';
import { SignIn, SignUp } from '@clerk/clerk-react';
import type { SupportedLanguage } from '@askmink/shared';
import { apiRequest } from '@/lib/api';
import { AskminkLogo } from '@/components/AskminkLogo';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface AuthScreenProps {
  appMode: 'self-hosted' | 'cloud';
  registrationOpen: boolean;
  clerkConfigured: boolean;
  lang: SupportedLanguage;
  onChangeLang: (lang: SupportedLanguage) => void;
  t: Record<string, string>;
  onAuthenticated: (user: any) => void;
}

function resolveAuthModeFromLocation(registrationOpen: boolean, appMode: 'self-hosted' | 'cloud'): 'login' | 'signup' {
  if (appMode === 'self-hosted') {
    if (registrationOpen) return 'signup';
    return 'login';
  }
  if (typeof window === 'undefined') return 'login';
  const seg = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  return seg === 'signup' ? 'signup' : 'login';
}

export function AuthScreen({
  appMode,
  registrationOpen,
  clerkConfigured,
  lang,
  onChangeLang,
  t,
  onAuthenticated,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'signup'>(() =>
    resolveAuthModeFromLocation(registrationOpen, appMode)
  );
  const [name, setName] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (appMode === 'self-hosted') {
      setMode(registrationOpen ? 'signup' : 'login');
    }
  }, [appMode, registrationOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const expectedPath = `/${mode}`;
    if (window.location.pathname !== expectedPath && !window.location.pathname.startsWith('/invite/')) {
      window.history.replaceState({ authMode: mode }, '', expectedPath);
    }
    function onPopState() {
      setMode(resolveAuthModeFromLocation(registrationOpen, appMode));
      setShowPassword(false);
      setError('');
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [appMode, registrationOpen, mode]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const endpoint = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const payload =
        mode === 'signup'
          ? { name, email, password, workspaceName: workspaceName || undefined }
          : { email, password };
      const res = await apiRequest<{ user: any }>(endpoint, { method: 'POST', body: payload });
      onAuthenticated(res.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (appMode === 'cloud') {
    return (
      <div className="min-h-screen relative overflow-hidden bg-background flex flex-col items-center justify-center px-4 py-8">
        {/* Subtle ambient Askmink mesh backdrop */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-56 mesh-banner opacity-60 [mask-image:linear-gradient(to_bottom,black_25%,transparent)]"
          aria-hidden="true"
        />

        {/* Single aligned 400px column */}
        <main className="relative z-10 w-full max-w-[400px] flex flex-col space-y-3.5">
          {/* Brand + language selector aligned flush with card edges */}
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

          {!clerkConfigured ? (
            <Alert variant="destructive" role="alert" className="w-full">
              <AlertDescription>
                {t.authClerkMissing ||
                  'Clerk is not configured. Set VITE_CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY in your environment.'}
              </AlertDescription>
            </Alert>
          ) : (
            <>
              <div
                role="tablist"
                aria-label="Authentication mode"
                className="w-full grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/80 border border-slate-300/70"
              >
                {(['login', 'signup'] as const).map((tabKey) => {
                  const active = mode === tabKey;
                  return (
                    <button
                      key={tabKey}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setMode(tabKey);
                        if (typeof window !== 'undefined') {
                          window.history.replaceState({ authMode: tabKey }, '', `/${tabKey}`);
                        }
                      }}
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
                {mode === 'signup' ? (
                  <SignUp
                    routing="virtual"
                    appearance={{
                      variables: {
                        borderRadius: '0.875rem',
                      },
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
                      variables: {
                        borderRadius: '0.875rem',
                      },
                      elements: {
                        rootBox: 'w-full',
                        cardBox: 'w-full shadow-md border border-border/70 rounded-2xl',
                      },
                    }}
                  />
                )}
              </div>
            </>
          )}
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6">
      <Card className="w-full max-w-md rounded-2xl shadow-sm overflow-hidden">
        <div className="mesh-banner px-6 py-5 border-b border-border">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className="size-9 rounded-xl bg-white border border-border/60 flex items-center justify-center shadow-sm shrink-0 overflow-hidden"
                aria-hidden="true"
              >
                <AskminkLogo className="size-8" />
              </div>
              <h1 className="text-lg font-semibold text-foreground tracking-tight">Askmink</h1>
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
          <form onSubmit={handleSubmit} className="space-y-4">
              {registrationOpen && (
                <Alert>
                  <ShieldCheck className="size-4" aria-hidden="true" />
                  <AlertDescription className="text-xs">
                    {t.authInitialSetupNotice ||
                      'Initial self-hosted setup: create the first administrator account. Public registration will close automatically afterwards.'}
                  </AlertDescription>
                </Alert>
              )}

              {registrationOpen && (
                <Tabs
                  value={mode}
                  onValueChange={(v) => {
                    const next = v === 'signup' ? 'signup' : 'login';
                    setMode(next);
                    setShowPassword(false);
                    setError('');
                    if (typeof window !== 'undefined') {
                      window.history.replaceState({ authMode: next }, '', `/${next}`);
                    }
                  }}
                >
                  <TabsList className="w-full">
                    <TabsTrigger value="signup">{t.signUp}</TabsTrigger>
                    <TabsTrigger value="login">{t.signIn}</TabsTrigger>
                  </TabsList>
                </Tabs>
              )}

              {mode === 'signup' && registrationOpen && (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="auth-name">{t.authFullName}</Label>
                    <Input
                      id="auth-name"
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
                    <Label htmlFor="auth-workspace">{t.authWorkspaceName}</Label>
                    <Input
                      id="auth-workspace"
                      name="workspaceName"
                      autoComplete="organization"
                      className="h-9 text-sm"
                      placeholder={t.authWorkspacePh}
                      value={workspaceName}
                      onChange={(e) => setWorkspaceName(e.target.value)}
                    />
                  </div>
                </>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="auth-email">{t.authEmail}</Label>
                <Input
                  id="auth-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="h-9 text-sm"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="auth-password">
                  {t.authPassword}{' '}
                  {mode === 'signup' && registrationOpen && (
                    <span className="text-muted-foreground font-normal">{t.authMinChars}</span>
                  )}
                </Label>
                <div className="relative">
                  <Input
                    id="auth-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    className="h-9 text-sm pr-10"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={mode === 'signup' ? 8 : 1}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={
                      showPassword ? t.hidePassword || 'Hide password' : t.showPassword || 'Show password'
                    }
                    aria-pressed={showPassword}
                    aria-controls="auth-password"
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
                  : mode === 'signup' && registrationOpen
                    ? t.authCreateWorkspace
                    : t.signIn}
              </Button>
            </form>
        </CardContent>
      </Card>
    </div>
  );
}
