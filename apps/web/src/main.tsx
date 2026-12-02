import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';
import { WidgetTestPage } from './components/WidgetTestPage';
import { CloudAuthBridge } from './components/CloudAuthBridge';
import { fetchAuthSession, type AuthSessionResponse } from './lib/api';

const isWidgetTestRoute =
  typeof window !== 'undefined' &&
  window.location.pathname.replace(/^\/+|\/+$/g, '') === 'widget-test';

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
    return (
      <div className="min-h-screen flex items-center justify-center text-xs text-muted-foreground">
        Loading Askmink...
      </div>
    );
  }

  if (boot.mode === 'cloud' && boot.clerkPublishableKey) {
    return (
      <CloudAuthBridge publishableKey={boot.clerkPublishableKey}>
        <App initialSession={boot} />
      </CloudAuthBridge>
    );
  }

  return <App initialSession={boot} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>{isWidgetTestRoute ? <WidgetTestPage /> : <AppRoot />}</StrictMode>
);
