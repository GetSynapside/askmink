import { useEffect, type ReactNode } from 'react';
import { ClerkProvider, useAuth, useClerk } from '@clerk/clerk-react';
import { setAuthTokenProvider } from '@/lib/api';
import { CloudAuthContext } from '@/lib/cloud-auth';

export { useCloudAuth, type CloudAuthContextValue } from '@/lib/cloud-auth';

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
