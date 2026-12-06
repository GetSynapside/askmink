import { createContext, useContext } from 'react';

export interface CloudAuthContextValue {
  enabled: boolean;
  isLoaded: boolean;
  isSignedIn: boolean;
  signOut: () => Promise<void>;
}

export const CloudAuthContext = createContext<CloudAuthContextValue>({
  enabled: false,
  isLoaded: true,
  isSignedIn: false,
  signOut: async () => undefined,
});

export function useCloudAuth(): CloudAuthContextValue {
  return useContext(CloudAuthContext);
}
