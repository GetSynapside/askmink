let csrfTokenCache = '';
let authTokenProvider: (() => Promise<string | null>) | null = null;
const WORKSPACE_STORAGE_KEY = 'askmink_active_workspace';

export function setAuthTokenProvider(provider: (() => Promise<string | null>) | null): void {
  authTokenProvider = provider;
}

export function getActiveWorkspaceId(): string {
  if (typeof window === 'undefined') return '';
  try {
    return localStorage.getItem(WORKSPACE_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setActiveWorkspaceId(workspaceId: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (workspaceId) localStorage.setItem(WORKSPACE_STORAGE_KEY, workspaceId);
    else localStorage.removeItem(WORKSPACE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export async function ensureCsrfToken(): Promise<string> {
  if (csrfTokenCache) return csrfTokenCache;
  const res = await fetch('/api/auth/csrf', { credentials: 'include' });
  const data = (await res.json()) as { csrfToken: string };
  csrfTokenCache = data.csrfToken;
  return csrfTokenCache;
}

async function buildAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (authTokenProvider) {
    try {
      const token = await authTokenProvider();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    } catch {
      // Ignore token retrieval errors; backend will return 401 if required
    }
  }
  const activeWs = getActiveWorkspaceId();
  if (activeWs) {
    headers['X-Workspace-Id'] = activeWs;
  }
  return headers;
}

export async function apiRequest<T = any>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    isFormData?: boolean;
  } = {}
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = await buildAuthHeaders();

  if (method !== 'GET' && method !== 'HEAD') {
    headers['X-CSRF-Token'] = await ensureCsrfToken();
  }

  let body: BodyInit | undefined;
  if (options.body !== undefined) {
    if (options.isFormData && options.body instanceof FormData) {
      body = options.body;
    } else {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }
  }

  const res = await fetch(path, {
    method,
    headers,
    body,
    credentials: 'include',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((data as any).message || (data as any).error || `HTTP ${res.status}`);
    (err as any).status = res.status;
    (err as any).data = data;
    throw err;
  }
  return data as T;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  role: 'owner' | 'admin' | 'member';
  isOwner: boolean;
  memberCount: number;
  agentCount: number;
  createdAt?: string;
}

export interface AuthSessionResponse {
  authenticated: boolean;
  user: any | null;
  workspaces: WorkspaceSummary[];
  mode: 'self-hosted' | 'cloud';
  isPlus?: boolean;
  planLimits?: {
    maxMonthlyConversations: number;
    maxKnowledgeSources: number;
    maxTeamMembers: number;
  } | null;
  registrationOpen: boolean;
  clerkPublishableKey: string | null;
}

let sessionInFlight: Promise<AuthSessionResponse> | null = null;

export function fetchAuthSession(force = false): Promise<AuthSessionResponse> {
  if (sessionInFlight && !force) return sessionInFlight;
  let run: Promise<AuthSessionResponse> | null = null;
  run = (async (): Promise<AuthSessionResponse> => {
    try {
      const headers = await buildAuthHeaders();
      const isInviteRoute =
        typeof window !== 'undefined' && window.location.pathname.startsWith('/invite/');
      const sessionUrl = isInviteRoute ? '/api/auth/session?noProvision=1' : '/api/auth/session';
      const res = await fetch(sessionUrl, {
        credentials: 'include',
        headers,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || typeof data !== 'object') {
        return {
          authenticated: false,
          user: null,
          workspaces: [],
          mode: 'self-hosted',
          registrationOpen: false,
          clerkPublishableKey: null,
        };
      }
      const authenticated = Boolean((data as any).authenticated && (data as any).user);
      const mode = (data as any).mode === 'cloud' ? 'cloud' : 'self-hosted';
      const envKey =
        typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_CLERK_PUBLISHABLE_KEY
          ? String((import.meta as any).env.VITE_CLERK_PUBLISHABLE_KEY)
          : null;
      return {
        authenticated,
        user: authenticated ? (data as any).user : null,
        workspaces: Array.isArray((data as any).workspaces) ? (data as any).workspaces : [],
        mode,
        registrationOpen: Boolean((data as any).registrationOpen),
        clerkPublishableKey:
          typeof (data as any).clerkPublishableKey === 'string' && (data as any).clerkPublishableKey
            ? (data as any).clerkPublishableKey
            : mode === 'cloud'
              ? envKey
              : null,
      };
    } catch {
      return {
        authenticated: false,
        user: null,
        workspaces: [],
        mode: 'self-hosted',
        registrationOpen: false,
        clerkPublishableKey: null,
      };
    } finally {
      if (sessionInFlight === run) {
        sessionInFlight = null;
      }
    }
  })();
  sessionInFlight = run;
  return run;
}
