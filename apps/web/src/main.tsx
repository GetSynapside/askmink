import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { AskminkLogo } from './components/AskminkLogo';
import { Spinner } from './components/ui/spinner';
import { fetchAuthSession, type AuthSessionResponse } from './lib/api';

const loadApp = () => import('./App');
const App = lazy(() => loadApp().then((m) => ({ default: m.App })));
const WidgetTestPage = lazy(() =>
  import('./components/WidgetTestPage').then((m) => ({ default: m.WidgetTestPage }))
);
const CloudAuthBridge = lazy(() =>
  import('./components/CloudAuthBridge').then((m) => ({ default: m.CloudAuthBridge }))
);

const isWidgetTestRoute =
  typeof window !== 'undefined' &&
  window.location.pathname.replace(/^\/+|\/+$/g, '') === 'widget-test';

// Preload main App bundle in parallel with /api/auth/session so boot doesn't waterfall
if (typeof window !== 'undefined' && !isWidgetTestRoute) {
  void loadApp();
}

function BootSplash() {
  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-3 p-6">
      <div className="size-10 rounded-xl bg-white border border-border/70 flex items-center justify-center shadow-xs overflow-hidden">
        <AskminkLogo className="size-8" />
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Spinner size="xs" decorative />
        <span>Loading Askmink...</span>
      </div>
    </div>
  );
}

function AppRoot() {
  const [boot, setBoot] = useState<AuthSessionResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchAuthSession()
      .then((res) => {
        if (!cancelled) setBoot(res);
      })
      .catch(() => {
        if (!cancelled) {
          setBoot({
            authenticated: false,
            user: null,
            workspaces: [],
            mode: 'self-hosted',
            registrationOpen: false,
            clerkPublishableKey: null,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!boot) {
    return <BootSplash />;
  }

  if (boot.mode === 'cloud' && boot.clerkPublishableKey) {
    return (
      <Suspense fallback={<BootSplash />}>
        <CloudAuthBridge publishableKey={boot.clerkPublishableKey}>
          <App initialSession={boot} />
        </CloudAuthBridge>
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<BootSplash />}>
      <App initialSession={boot} />
    </Suspense>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isWidgetTestRoute ? (
      <Suspense fallback={<BootSplash />}>
        <WidgetTestPage />
      </Suspense>
    ) : (
      <AppRoot />
    )}
  </StrictMode>
);
