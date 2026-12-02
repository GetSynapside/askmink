import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { ClerkProvider, useAuth, useClerk } from '@clerk/clerk-react';
import { setAuthTokenProvider } from '@/lib/api';

export interface CloudAuthContextValue {
  enabled: boolean;
  isLoaded: boolean;
  isSignedIn: boolean;
  signOut: () => Promise<void>;
}

const CloudAuthContext = createContext<CloudAuthContextValue>({
  enabled: false,
  isLoaded: true,
  isSignedIn: false,
  signOut: async () => undefined,
});

export function useCloudAuth(): CloudAuthContextValue {
  return useContext(CloudAuthContext);
}

function ClerkAuthSync({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const clerk = useClerk();

  useEffect(() => {
    setAuthTokenProvider(() => getToken());
    return () => {
      setAuthTokenProvider(null);
    };
  }, [getToken]);

  return (
    <CloudAuthContext.Provider
      value={{
        enabled: true,
        isLoaded,
        isSignedIn: Boolean(isSignedIn),
        signOut: async () => {
          await clerk.signOut();
        },
      }}
    >
      {children}
    </CloudAuthContext.Provider>
  );
}

export function CloudAuthBridge({
  publishableKey,
  children,
}: {
  publishableKey: string;
  children: ReactNode;
}) {
  return (
    <ClerkProvider publishableKey={publishableKey}>
      <ClerkAuthSync>{children}</ClerkAuthSync>
    </ClerkProvider>
  );
}
