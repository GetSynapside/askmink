import { lazy, Suspense, useEffect, useRef, useState, useTransition } from 'react';
import {
  Blocks,
  BookOpen,
  Bot,
  Building2,
  Calendar,
  Check,
  ChevronsUpDown,
  Clock,
  Code2,
  Copy,
  Database,
  FileText,
  Gauge,
  GitBranch,
  Globe,
  Inbox,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Paintbrush,
  Plus,
  Search,
  Settings,
  ShoppingBag,
  Sparkles,
  Star,
  Ticket,
  Trash2,
  User,
  UserPlus,
  Users,
  Webhook,
  Wrench,
  X,
} from 'lucide-react';
import type { SupportedLanguage, WorkspaceQuotaSummary } from '@askmink/shared';
import {
  apiRequest,
  fetchAuthSession,
  setActiveWorkspaceId,
  type AuthSessionResponse,
  type WorkspaceSummary,
} from '@/lib/api';
import { clearQueryCache, useCachedQuery } from '@/lib/query-cache';
import { DICT } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { AskminkLogo } from '@/components/AskminkLogo';
import { QuotaTopBanner } from '@/components/QuotaTopBanner';
import { useCloudAuth } from '@/lib/cloud-auth';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
const loadInboxView = () => import('@/components/InboxView');
const loadKnowledgeView = () => import('@/components/KnowledgeView');
const loadToolsMcpView = () => import('@/components/ToolsMcpView');
const loadScheduleViews = () => import('@/components/ScheduleViews');
const loadProductsView = () => import('@/components/ProductsView');
const loadTicketsView = () => import('@/components/TicketsView');
const loadLeadsView = () => import('@/components/LeadsView');
const loadRatingsView = () => import('@/components/RatingsView');
const loadWebhooksView = () => import('@/components/WebhooksView');
const loadSettingsByokView = () => import('@/components/SettingsByokView');
const loadAccountViews = () => import('@/components/AccountViews');
const loadOverviewView = () => import('@/components/OverviewView');
const loadBehaviorView = () => import('@/components/BehaviorView');
const loadPlaygroundView = () => import('@/components/PlaygroundView');
const loadWidgetStudioView = () => import('@/components/WidgetStudioView');
const loadTeamView = () => import('@/components/TeamView');
const loadQuotaView = () => import('@/components/QuotaView');

const AuthScreen = lazy(() =>
  import('@/components/AuthScreen').then((m) => ({ default: m.AuthScreen }))
);
const InviteAcceptScreen = lazy(() =>
  import('@/components/InviteAcceptScreen').then((m) => ({ default: m.InviteAcceptScreen }))
);
const TeamView = lazy(() => loadTeamView().then((m) => ({ default: m.TeamView })));
const QuotaView = lazy(() => loadQuotaView().then((m) => ({ default: m.QuotaView })));
const OverviewView = lazy(() => loadOverviewView().then((m) => ({ default: m.OverviewView })));
const BehaviorView = lazy(() => loadBehaviorView().then((m) => ({ default: m.BehaviorView })));
const PlaygroundView = lazy(() =>
  loadPlaygroundView().then((m) => ({ default: m.PlaygroundView }))
);
const WidgetStudioView = lazy(() =>
  loadWidgetStudioView().then((m) => ({ default: m.WidgetStudioView }))
);
const AgentOnboardingFlow = lazy(() =>
  import('@/components/AgentOnboardingFlow').then((m) => ({ default: m.AgentOnboardingFlow }))
);
const AccountProfileView = lazy(() =>
  loadAccountViews().then((m) => ({ default: m.AccountProfileView }))
);
const AccountWorkspaceView = lazy(() =>
  loadAccountViews().then((m) => ({ default: m.AccountWorkspaceView }))
);
const InboxView = lazy(() => loadInboxView().then((m) => ({ default: m.InboxView })));
const KnowledgeView = lazy(() =>
  loadKnowledgeView().then((m) => ({ default: m.KnowledgeView }))
);
const LeadsView = lazy(() => loadLeadsView().then((m) => ({ default: m.LeadsView })));
const RatingsView = lazy(() => loadRatingsView().then((m) => ({ default: m.RatingsView })));
const ProductsView = lazy(() =>
  loadProductsView().then((m) => ({ default: m.ProductsView }))
);
const ScheduleView = lazy(() =>
  loadScheduleViews().then((m) => ({ default: m.ScheduleView }))
);
const ScheduleRulesView = lazy(() =>
  loadScheduleViews().then((m) => ({ default: m.ScheduleRulesView }))
);
const SettingsByokView = lazy(() =>
  loadSettingsByokView().then((m) => ({ default: m.SettingsByokView }))
);
const TicketsView = lazy(() => loadTicketsView().then((m) => ({ default: m.TicketsView })));
const ToolsMcpView = lazy(() =>
  loadToolsMcpView().then((m) => ({ default: m.ToolsMcpView }))
);
const WebhooksView = lazy(() =>
  loadWebhooksView().then((m) => ({ default: m.WebhooksView }))
);

const TAB_PREFETCHERS: Record<string, () => Promise<unknown>> = {
  overview: loadOverviewView,
  workflow: loadBehaviorView,
  behavior: loadBehaviorView,
  widget: loadWidgetStudioView,
  playground: loadPlaygroundView,
  inbox: loadInboxView,
  knowledge: loadKnowledgeView,
  tools: loadToolsMcpView,
  products: loadProductsView,
  schedule: loadScheduleViews,
  'schedule-rules': loadScheduleViews,
  tickets: loadTicketsView,
  leads: loadLeadsView,
  ratings: loadRatingsView,
  webhooks: loadWebhooksView,
  'account/byok': loadSettingsByokView,
  'account/byok/chat': loadSettingsByokView,
  'account/byok/embedding': loadSettingsByokView,
  'account/settings': loadAccountViews,
  'account/profile': loadAccountViews,
  'account/workspace': loadAccountViews,
  'account/team': loadTeamView,
  'account/quota': loadQuotaView,
};

function prefetchTabChunk(tabId: string) {
  const loader = TAB_PREFETCHERS[tabId];
  if (loader) {
    void loader().catch(() => undefined);
  }
}

function ViewLoadingFallback({ label }: { label?: string }) {
  return (
    <div
      className="flex-1 min-h-[240px] flex items-center justify-center p-6"
      aria-busy="true"
    >
      <Spinner size="md" label={label} />
    </div>
  );
}

function FullScreenLoadingFallback({ label }: { label?: string }) {
  return (
    <div
      className="min-h-screen bg-background flex flex-col items-center justify-center gap-3 p-6"
      aria-busy="true"
    >
      <div className="size-10 rounded-xl bg-white border border-border/70 flex items-center justify-center shadow-xs overflow-hidden">
        <AskminkLogo className="size-8" />
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Spinner size="xs" decorative />
        <span>{label || 'Loading Askmink...'}</span>
      </div>
    </div>
  );
}

const LANG_STORAGE_KEY = 'askmink_ui_lang';
const AGENT_STORAGE_KEY = 'askmink_active_agent';

const LANGUAGE_OPTIONS: { code: SupportedLanguage; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'pt', label: 'Português' },
  { code: 'es', label: 'Español' },
];

function getUserInitials(name?: string, email?: string): string {
  const source = (name || email || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  const first = parts[0];
  const last = parts[parts.length - 1];
  if (parts.length >= 2 && first && last) {
    return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function maskEmail(email?: string): string {
  if (!email) return '';
  const atIndex = email.indexOf('@');
  if (atIndex <= 0) return email;
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

const ACCOUNT_TABS = new Set([
  'account/byok',
  'account/byok/chat',
  'account/byok/embedding',
  'account/settings',
  'account/profile',
  'account/workspace',
  'account/team',
  'account/quota',
]);

const VALID_TABS = new Set([
  'overview',
  'workflow',
  'behavior',
  'widget',
  'playground',
  'inbox',
  'knowledge',
  'tools',
  'products',
  'schedule',
  'schedule-rules',
  'tickets',
  'leads',
  'ratings',
  'webhooks',
  'account/byok',
  'account/byok/chat',
  'account/byok/embedding',
  'account/settings',
  'account/profile',
  'account/workspace',
  'account/team',
  'account/quota',
]);

function resolveInviteTokenFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const match = /^\/invite\/([^/]+)\/?$/.exec(window.location.pathname);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

function resolveInitialLanguage(): SupportedLanguage {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'en' || saved === 'pt' || saved === 'es') {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  const navLang = (typeof navigator !== 'undefined' ? navigator.language : '').toLowerCase();
  if (navLang.startsWith('pt')) return 'pt';
  if (navLang.startsWith('es')) return 'es';
  return 'en';
}

function resolveTabFromLocation(): string {
  if (typeof window === 'undefined') return 'overview';
  const path = window.location.pathname.replace(/^\/+|\/+$/g, '');
  if (path === 'account/byok/embedding' || path === 'byok/embedding') {
    return 'account/byok/embedding';
  }
  if (
    path === 'account/byok' ||
    path === 'account/byok/chat' ||
    path === 'byok' ||
    path === 'byok/chat'
  ) {
    return 'account/byok/chat';
  }
  if (
    path === 'account/settings' ||
    path === 'account/setting' ||
    path === 'settings' ||
    path === 'account/workspace' ||
    path === 'workspace'
  ) {
    return 'account/workspace';
  }
  if (path === 'account/team' || path === 'team') {
    return 'account/team';
  }
  if (path === 'account/quota' || path === 'quota') {
    return 'account/quota';
  }
  const seg = path.split('/')[0] || '';
  return VALID_TABS.has(seg) ? seg : 'overview';
}

function resolveAgentIdFromLocation(): string {
  if (typeof window === 'undefined') return '';
  const fromQuery = new URLSearchParams(window.location.search).get('agent');
  if (fromQuery) return fromQuery;
  try {
    return localStorage.getItem(AGENT_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

// Prefetch the active route's view chunk immediately when App evaluates
if (typeof window !== 'undefined') {
  prefetchTabChunk(resolveTabFromLocation());
}

export function App({ initialSession }: { initialSession?: AuthSessionResponse }) {
  const cloudAuth = useCloudAuth();
  const [pendingConversationId, setPendingConversationId] = useState<string | null>(null);
  const [pendingTicketId, setPendingTicketId] = useState<string | null>(null);
  const [pendingLeadId, setPendingLeadId] = useState<string | null>(null);
  const [pendingBookingId, setPendingBookingId] = useState<string | null>(null);
  const [appMode, setAppMode] = useState<'self-hosted' | 'cloud'>(
    initialSession?.mode ?? 'self-hosted'
  );
  const [registrationOpen, setRegistrationOpen] = useState<boolean>(
    initialSession?.registrationOpen ?? false
  );
  const [clerkConfigured, setClerkConfigured] = useState<boolean>(
    Boolean(initialSession?.clerkPublishableKey)
  );
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>(
    initialSession?.workspaces ?? []
  );
  const [inviteToken, setInviteToken] = useState<string | null>(resolveInviteTokenFromLocation);
  const [showNewWorkspaceDialog, setShowNewWorkspaceDialog] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const [user, setUser] = useState<any>(initialSession?.user ?? null);
  const [isPlus, setIsPlus] = useState<boolean>(
    Boolean(initialSession?.isPlus ?? initialSession?.user?.isPlus)
  );
  const [workspaceQuota, setWorkspaceQuota] = useState<WorkspaceQuotaSummary | null>(null);
  const [checking, setChecking] = useState<boolean>(
    () => !(initialSession && initialSession.mode !== 'cloud')
  );
  const usedInitialSessionRef = useRef(false);
  const [agentsLoaded, setAgentsLoaded] = useState(false);
  const [switchingWorkspace, setSwitchingWorkspace] = useState(false);
  const [agents, setAgents] = useState<any[]>([]);
  const [activeAgentId, setActiveAgentIdState] = useState<string>(resolveAgentIdFromLocation);
  const [tab, setTabState] = useState<string>(resolveTabFromLocation);
  const [isTabPending, startTabTransition] = useTransition();
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [pendingTab, setPendingTab] = useState<string | null>(null);
  const [savingPendingTab, setSavingPendingTab] = useState(false);
  const saveHandlerRef = useRef<(() => Promise<boolean>) | null>(null);
  const [lang, setLangState] = useState<SupportedLanguage>(resolveInitialLanguage);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showNewAgentWizard, setShowNewAgentWizard] = useState(false);
  const [agentPendingDelete, setAgentPendingDelete] = useState<any | null>(null);
  const [deletingAgent, setDeletingAgent] = useState(false);
  const [showEmbed, setShowEmbed] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [showQuickJump, setShowQuickJump] = useState(false);
  const railRef = useRef<HTMLDivElement | null>(null);
  const lastTabByContextRef = useRef<Record<string, string>>({});

  const t: Record<string, string> = DICT[lang];

  function setLang(next: SupportedLanguage) {
    setLangState(next);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors
    }
  }

  function updateBrowserUrl(nextTab: string, nextAgentId?: string, replace = false) {
    if (typeof window === 'undefined') return;
    const safeTab = VALID_TABS.has(nextTab) ? nextTab : 'overview';
    const isAccountTab = ACCOUNT_TABS.has(safeTab);
    const params = new URLSearchParams(window.location.search);
    if (isAccountTab) {
      params.delete('agent');
    } else if (nextAgentId) {
      params.set('agent', nextAgentId);
    } else if (nextAgentId === '') {
      params.delete('agent');
    }
    const qs = params.toString();
    const targetUrl = `/${safeTab}${qs ? `?${qs}` : ''}`;
    if (window.location.pathname + window.location.search !== targetUrl) {
      if (replace) {
        window.history.replaceState({ tab: safeTab }, '', targetUrl);
      } else {
        window.history.pushState({ tab: safeTab }, '', targetUrl);
      }
    }
  }

  function setActiveAgentId(nextId: string) {
    setActiveAgentIdState(nextId);
    try {
      if (nextId) localStorage.setItem(AGENT_STORAGE_KEY, nextId);
      else localStorage.removeItem(AGENT_STORAGE_KEY);
    } catch {
      // Ignore storage write errors
    }
    updateBrowserUrl(tab, nextId, true);
  }

  function handleSelectTab(nextTab: string) {
    const safeTab = VALID_TABS.has(nextTab) ? nextTab : 'overview';
    if (safeTab !== tab && hasUnsavedChanges) {
      setPendingTab(safeTab);
      return;
    }
    prefetchTabChunk(safeTab);
    setMobileMenuOpen(false);
    updateBrowserUrl(safeTab, activeAgentId || undefined, false);
    startTabTransition(() => {
      setTabState(safeTab);
    });
  }

  function confirmLeaveTab() {
    if (!pendingTab) return;
    const target = pendingTab;
    prefetchTabChunk(target);
    setPendingTab(null);
    setHasUnsavedChanges(false);
    setMobileMenuOpen(false);
    updateBrowserUrl(target, activeAgentId || undefined, false);
    startTabTransition(() => {
      setTabState(target);
    });
  }

  async function saveAndLeaveTab() {
    if (!pendingTab) return;
    if (!saveHandlerRef.current) {
      confirmLeaveTab();
      return;
    }
    setSavingPendingTab(true);
    try {
      const ok = await saveHandlerRef.current();
      if (ok) {
        confirmLeaveTab();
      } else {
        setPendingTab(null);
      }
    } finally {
      setSavingPendingTab(false);
    }
  }

  useEffect(() => {
    prefetchTabChunk(tab);
  }, [tab]);

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const inboxContext = {
    id: 'inbox',
    label: t.inbox,
    icon: Inbox,
    defaultTab: 'inbox',
    items: [{ id: 'inbox', label: t.inbox, icon: Inbox }],
  };

  const appsContext = {
    id: 'apps',
    label: t.contextApps || 'App Settings',
    icon: Blocks,
    defaultTab: 'workflow',
    items: [
      { id: 'workflow', label: t.workflowNavLabel || 'Workflow', icon: GitBranch },
      { id: 'behavior', label: t.tabPromptRules, icon: FileText },
      { id: 'widget', label: t.widgetStudio, icon: Paintbrush },
      { id: 'playground', label: t.playground, icon: Sparkles },
      { id: 'webhooks', label: t.webhooks, icon: Webhook },
    ],
  };

  const settingsContext = {
    id: 'settings',
    label: t.contextSettings || t.settingsNavLabel || 'Settings',
    icon: Settings,
    defaultTab: 'account/profile',
    groups: [
      {
        id: 'account',
        label: t.settingsGroupAccount || t.accountSectionLabel || 'Account',
        items: [
          { id: 'account/profile', label: t.profileNavLabel || 'Profile', icon: User },
          { id: 'account/team', label: t.teamNavLabel || 'Team', icon: UserPlus },
          ...(appMode === 'cloud'
            ? [{ id: 'account/quota', label: t.quotaNavLabel || 'Quota & Plan', icon: Gauge }]
            : []),
        ],
      },
      {
        id: 'workspace',
        label: t.settingsGroupWorkspace || t.workspaceLabel || 'Workspace',
        items: [
          { id: 'account/workspace', label: t.workspaceNavLabel || 'Workspace', icon: Building2 },
          { id: 'account/byok/chat', label: t.byokNavLabel || 'BYOK', icon: KeyRound },
        ],
      },
    ],
    items: [
      { id: 'account/profile', label: t.profileNavLabel || 'Profile', icon: User },
      { id: 'account/team', label: t.teamNavLabel || 'Team', icon: UserPlus },
      { id: 'account/workspace', label: t.workspaceNavLabel || 'Workspace', icon: Building2 },
      ...(appMode === 'cloud'
        ? [{ id: 'account/quota', label: t.quotaNavLabel || 'Quota & Plan', icon: Gauge }]
        : []),
      { id: 'account/byok/chat', label: t.byokNavLabel || 'BYOK', icon: KeyRound },
    ],
  };

  const primaryContexts = [
    {
      id: 'overview',
      label: t.overview || 'Overview',
      icon: LayoutDashboard,
      defaultTab: 'overview',
      items: [{ id: 'overview', label: t.overview || 'Overview', icon: LayoutDashboard }],
    },
    inboxContext,
    appsContext,
    {
      id: 'tickets',
      label: t.contextTickets || t.tickets,
      icon: Ticket,
      defaultTab: 'tickets',
      items: [{ id: 'tickets', label: t.tickets, icon: Ticket }],
    },
    {
      id: 'leads',
      label: t.contextLeads || t.navLeads,
      icon: Users,
      defaultTab: 'leads',
      items: [{ id: 'leads', label: t.navLeads, icon: Users }],
    },
    {
      id: 'ratings',
      label: t.ratingsNav || 'Ratings',
      icon: Star,
      defaultTab: 'ratings',
      items: [{ id: 'ratings', label: t.ratingsNav || 'Ratings', icon: Star }],
    },
    {
      id: 'schedule',
      label: t.contextSchedule || t.schedule,
      icon: Calendar,
      defaultTab: 'schedule',
      items: [
        { id: 'schedule', label: t.schedule, icon: Calendar },
        { id: 'schedule-rules', label: t.scheduleRulesTitle || 'Weekly Rules', icon: Clock },
      ],
    },
    {
      id: 'data',
      label: t.contextData || 'Information & Data',
      icon: Database,
      defaultTab: 'knowledge',
      items: [
        { id: 'knowledge', label: t.knowledge, icon: BookOpen },
        { id: 'tools', label: t.tools, icon: Wrench },
        { id: 'products', label: t.products, icon: ShoppingBag },
      ],
    },
  ];

  const appContexts = [...primaryContexts, settingsContext];

  const activeContext =
    appContexts.find((ctx) => ctx.items.some((item) => item.id === tab)) ??
    (ACCOUNT_TABS.has(tab) ? settingsContext : appsContext);
  const showContextSidebar = activeContext.items.length > 1;

  const allNavItems = appContexts.flatMap((c) => c.items);
  const currentNav = allNavItems.find((n) => n.id === tab);

  function handleSelectContext(contextId: string) {
    const ctx = appContexts.find((c) => c.id === contextId);
    if (!ctx) return;
    if (activeContext.id === ctx.id && ctx.items.some((item) => item.id === tab)) {
      return;
    }
    const remembered = lastTabByContextRef.current[ctx.id];
    const targetTab =
      remembered && ctx.items.some((item) => item.id === remembered)
        ? remembered
        : ctx.defaultTab;
    handleSelectTab(targetTab);
  }

  useEffect(() => {
    const owner = appContexts.find((ctx) => ctx.items.some((item) => item.id === tab));
    if (owner) {
      lastTabByContextRef.current[owner.id] = tab;
    }
  }, [tab]);

  async function loadAgents(preferredId?: string) {
    try {
      const res = await apiRequest<{ items: any[] }>('/api/agents');
      const items = res.items || [];
      setAgents(items);

      const desired = preferredId ?? activeAgentId;
      if (desired && items.some((a) => a.id === desired)) {
        setActiveAgentId(desired);
      } else if (items[0]) {
        setActiveAgentId(items[0].id);
      } else {
        setActiveAgentId('');
      }
    } finally {
      setAgentsLoaded(true);
    }
  }

  useEffect(() => {
    if (cloudAuth.enabled && !cloudAuth.isLoaded) return;
    let cancelled = false;

    // Self-hosted initialSession was already fetched in AppRoot: avoid redundant /api/auth/session request
    if (!cloudAuth.enabled && initialSession) {
      setChecking(false);
      if (initialSession.authenticated && initialSession.user) {
        if (initialSession.user.workspaceId) {
          setActiveWorkspaceId(initialSession.user.workspaceId);
        }
        if (!usedInitialSessionRef.current) {
          usedInitialSessionRef.current = true;
          void loadAgents();
        }
      } else {
        setUser(null);
        setAgents([]);
        setAgentsLoaded(false);
      }
      return () => {
        cancelled = true;
      };
    }

    setChecking(true);
    fetchAuthSession(true)
      .then((res) => {
        if (cancelled) return;
        setAppMode(res.mode);
        setRegistrationOpen(res.registrationOpen);
        setClerkConfigured(Boolean(res.clerkPublishableKey));
        setWorkspaces(res.workspaces || []);
        if (res.authenticated && res.user) {
          setUser(res.user);
          setIsPlus(Boolean((res as any).isPlus ?? res.user?.isPlus));
          if (res.user.workspaceId) {
            setActiveWorkspaceId(res.user.workspaceId);
          }
          return loadAgents();
        }
        setUser(null);
        setAgents([]);
        setAgentsLoaded(false);
        return undefined;
      })
      .catch(() => {
        if (!cancelled) {
          setUser(null);
          setAgents([]);
          setAgentsLoaded(false);
        }
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cloudAuth.enabled, cloudAuth.isLoaded, cloudAuth.isSignedIn]);

  // Ensure canonical URL path once authenticated
  useEffect(() => {
    if (checking || !user) return;
    const initialPath = window.location.pathname.replace(/^\/+|\/+$/g, '');
    const normalizedPath = `/${tab}`;
    if (
      window.location.pathname === '/' ||
      initialPath === 'login' ||
      initialPath === 'signup' ||
      initialPath === 'settings' ||
      initialPath === 'account/setting' ||
      initialPath === 'byok' ||
      initialPath === 'profile' ||
      (ACCOUNT_TABS.has(tab) && window.location.search.includes('agent=')) ||
      window.location.pathname !== normalizedPath
    ) {
      updateBrowserUrl(tab, ACCOUNT_TABS.has(tab) ? undefined : activeAgentId || undefined, true);
    }
  }, [checking, user]);

  // Fetch workspace quota for Free Cloud accounts to power the 90%+ top alert bar
  useEffect(() => {
    if (!user || appMode !== 'cloud' || isPlus) {
      setWorkspaceQuota(null);
      return;
    }
    let cancelled = false;
    apiRequest<{ quota: WorkspaceQuotaSummary }>('/api/account/quota')
      .then((res) => {
        if (!cancelled) {
          setWorkspaceQuota(res.quota ?? null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setWorkspaceQuota(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user?.workspaceId, appMode, isPlus]);

  // Sync browser Back/Forward when authenticated
  useEffect(() => {
    if (!user) return;
    function onPopState() {
      const nextTab = resolveTabFromLocation();
      setTabState(nextTab);
      const queryAgent = new URLSearchParams(window.location.search).get('agent');
      if (queryAgent) {
        setActiveAgentIdState(queryAgent);
      }
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [user]);

  // Start fetching overview in parallel with /api/agents when activeAgentId is already in the URL
  const overviewKey = user && activeAgentId ? `agents/${activeAgentId}/overview` : null;
  const {
    data: overview,
    isLoading: overviewLoading,
    isValidating: overviewValidating,
  } = useCachedQuery<any>(
    overviewKey,
    () => apiRequest(`/api/agents/${activeAgentId}/overview`),
    { enabled: tab === 'overview' }
  );

  // Sync document language and page title
  useEffect(() => {
    document.documentElement.lang = lang;
    if (!user) {
      document.title = 'Askmink';
      return;
    }
    if (currentNav?.label) {
      document.title = `${currentNav.label} | Askmink`;
    }
  }, [lang, currentNav, user]);

  // Global Cmd/Ctrl+K shortcut
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowQuickJump((prev) => !prev);
      } else if (e.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Progressive enhancement for interestfor tooltips in browsers without native support
  useEffect(() => {
    const rail = railRef.current;
    if (!rail || typeof window === 'undefined') return;
    if ('interestForElement' in HTMLButtonElement.prototype) return;

    const supportsAnchor =
      typeof CSS !== 'undefined' && CSS.supports('position-area', 'inline-end');
    let hideTimer: number | null = null;
    let activeTooltip: HTMLElement | null = null;

    const clearTimer = () => {
      if (hideTimer !== null) {
        window.clearTimeout(hideTimer);
        hideTimer = null;
      }
    };

    const showFor = (trigger: HTMLElement) => {
      const targetId = trigger.getAttribute('interestfor');
      if (!targetId) return;
      const tip = document.getElementById(targetId);
      if (!tip) return;
      clearTimer();
      if (activeTooltip && activeTooltip !== tip) {
        try {
          activeTooltip.hidePopover?.();
        } catch {
          // Ignore popover errors on older browsers
        }
      }
      if (!supportsAnchor) {
        const rect = trigger.getBoundingClientRect();
        tip.style.left = `${rect.right + 8}px`;
        tip.style.top = `${rect.top + rect.height / 2}px`;
        tip.style.transform = 'translateY(-50%)';
      }
      try {
        tip.showPopover?.();
        activeTooltip = tip;
      } catch {
        // Ignore if popover API is unavailable
      }
    };

    const scheduleHide = (tip: HTMLElement) => {
      clearTimer();
      hideTimer = window.setTimeout(() => {
        try {
          tip.hidePopover?.();
        } catch {
          // Ignore popover errors
        }
        if (activeTooltip === tip) activeTooltip = null;
      }, 100);
    };

    const onPointerOver = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const trigger = target?.closest<HTMLElement>('[interestfor]');
      if (trigger) {
        showFor(trigger);
        return;
      }
      if (target?.closest('.rail-tooltip')) {
        clearTimer();
      }
    };

    const onPointerOut = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const trigger = target?.closest<HTMLElement>('[interestfor]');
      const tip = target?.closest<HTMLElement>('.rail-tooltip');
      if (trigger) {
        const id = trigger.getAttribute('interestfor');
        const el = id ? document.getElementById(id) : null;
        if (el) scheduleHide(el);
      } else if (tip) {
        scheduleHide(tip);
      }
    };

    const onFocusIn = (e: FocusEvent) => {
      const trigger = (e.target as HTMLElement | null)?.closest<HTMLElement>('[interestfor]');
      if (trigger) showFor(trigger);
    };

    const onFocusOut = (e: FocusEvent) => {
      const trigger = (e.target as HTMLElement | null)?.closest<HTMLElement>('[interestfor]');
      if (!trigger) return;
      const id = trigger.getAttribute('interestfor');
      const el = id ? document.getElementById(id) : null;
      if (el) scheduleHide(el);
    };

    rail.addEventListener('pointerover', onPointerOver);
    rail.addEventListener('pointerout', onPointerOut);
    rail.addEventListener('focusin', onFocusIn);
    rail.addEventListener('focusout', onFocusOut);
    return () => {
      clearTimer();
      rail.removeEventListener('pointerover', onPointerOver);
      rail.removeEventListener('pointerout', onPointerOut);
      rail.removeEventListener('focusin', onFocusIn);
      rail.removeEventListener('focusout', onFocusOut);
    };
  }, [user, agentsLoaded, agents.length]);

  async function confirmDeleteAgent() {
    if (!agentPendingDelete || deletingAgent) return;
    setDeletingAgent(true);
    try {
      const idToDelete = agentPendingDelete.id;
      await apiRequest(`/api/agents/${idToDelete}`, { method: 'DELETE' });
      try {
        localStorage.removeItem(`askmink_widget_prefs_${idToDelete}`);
        localStorage.removeItem(`askmink_workflow_${idToDelete}`);
      } catch {
        // Ignore storage cleanup errors
      }
      setAgentPendingDelete(null);
      await loadAgents(activeAgentId === idToDelete ? '' : activeAgentId);
    } finally {
      setDeletingAgent(false);
    }
  }

  async function handleSwitchWorkspace(nextWorkspaceId: string) {
    if (!nextWorkspaceId || nextWorkspaceId === user?.workspaceId) return;
    setSwitchingWorkspace(true);
    try {
      const res = await apiRequest<{ user: any; workspaces: WorkspaceSummary[] }>(
        `/api/workspaces/${nextWorkspaceId}/switch`,
        { method: 'POST' }
      );
      clearQueryCache();
      setActiveWorkspaceId(res.user.workspaceId);
      setUser(res.user);
      setIsPlus(Boolean((res as any).isPlus ?? res.user?.isPlus));
      setWorkspaces(res.workspaces || []);
      await loadAgents('');
      handleSelectTab('overview');
    } catch {
      // Ignore switch errors
    } finally {
      setSwitchingWorkspace(false);
    }
  }

  async function handleCreateWorkspace(e: React.FormEvent) {
    e.preventDefault();
    if (!newWorkspaceName.trim() || creatingWorkspace) return;
    setCreatingWorkspace(true);
    try {
      const res = await apiRequest<{ workspace: WorkspaceSummary }>('/api/workspaces', {
        method: 'POST',
        body: { name: newWorkspaceName.trim() },
      });
      setShowNewWorkspaceDialog(false);
      setNewWorkspaceName('');
      await handleSwitchWorkspace(res.workspace.id);
    } finally {
      setCreatingWorkspace(false);
    }
  }

  async function handleLogout() {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    if (cloudAuth.enabled) {
      await cloudAuth.signOut().catch(() => undefined);
    }
    clearQueryCache();
    setActiveWorkspaceId(null);
    setAgents([]);
    setAgentsLoaded(false);
    setWorkspaces([]);
    setUser(null);
    window.location.href = '/login';
  }

  async function handleCopySnippet(snippet: string) {
    try {
      await navigator.clipboard.writeText(snippet);
      if (activeAgentId) {
        localStorage.setItem(`askmink_check_embed_${activeAgentId}`, '1');
      }
      setCopiedSnippet(true);
      setTimeout(() => setCopiedSnippet(false), 1800);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  }

  if (inviteToken) {
    return (
      <Suspense fallback={<FullScreenLoadingFallback label={t.loadingApp} />}>
        <InviteAcceptScreen
          token={inviteToken}
          appMode={appMode}
          lang={lang}
          onChangeLang={setLang}
          t={t}
          onAccepted={async (u, wsList) => {
            setInviteToken(null);
            setWorkspaces(wsList);
            setAgentsLoaded(false);
            setUser(u);
            if (typeof window !== 'undefined') {
              window.history.replaceState({}, '', '/overview');
            }
            setTabState('overview');
            await loadAgents('').catch(() => undefined);
          }}
          onBackToLogin={() => {
            setInviteToken(null);
            if (typeof window !== 'undefined') {
              window.history.replaceState({}, '', '/login');
            }
          }}
        />
      </Suspense>
    );
  }

  if (checking) {
    return <FullScreenLoadingFallback label={t.loadingApp} />;
  }

  if (!user) {
    return (
      <Suspense fallback={<FullScreenLoadingFallback label={t.loadingApp} />}>
        <AuthScreen
          appMode={appMode}
          registrationOpen={registrationOpen}
          clerkConfigured={clerkConfigured}
          lang={lang}
          onChangeLang={setLang}
          t={t}
          onAuthenticated={async (u) => {
            setAgentsLoaded(false);
            setUser(u);
            if (u?.workspaceId) setActiveWorkspaceId(u.workspaceId);
            const session = await fetchAuthSession(true).catch(() => null);
            if (session) {
              setRegistrationOpen(session.registrationOpen);
              setWorkspaces(session.workspaces || []);
            }
            await loadAgents().catch(() => undefined);
          }}
        />
      </Suspense>
    );
  }

  if (!agentsLoaded && !switchingWorkspace) {
    return <FullScreenLoadingFallback label={t.loadingApp} />;
  }

  // Mandatory Full-Screen Onboarding when user has 0 agents
  if (agentsLoaded && agents.length === 0) {
    return (
      <Suspense fallback={<FullScreenLoadingFallback label={t.loadingApp} />}>
        <AgentOnboardingFlow
          mode="first-agent"
          user={user}
          lang={lang}
          onChangeLang={setLang}
          onLogout={handleLogout}
          t={t}
          onCreated={async (created) => {
            await loadAgents(created.id);
            handleSelectTab('overview');
          }}
        />
      </Suspense>
    );
  }

  const activeAgent = agents.find((a) => a.id === activeAgentId) || agents[0] || null;
  const embedSnippet = activeAgent
    ? `<script src="${window.location.origin}/widget.js" data-agent="${activeAgent.id}"></script>`
    : '';

  const renderNavItem = (item: {
    id: string;
    label?: string;
    icon: any;
    children?: Array<{ id: string; label: string }>;
  }) => {
    const Icon = item.icon;
    const hasChildren = Array.isArray(item.children) && item.children.length > 0;
    const isActive = hasChildren
      ? item.children!.some((c) => c.id === tab) || tab === 'account/byok'
      : tab === item.id ||
        (item.id === 'account/byok/chat' &&
          (tab === 'account/byok' || tab === 'account/byok/embedding'));
    const isAccountItem = ACCOUNT_TABS.has(item.id);
    const href =
      !isAccountItem && activeAgentId
        ? `/${item.id}?agent=${encodeURIComponent(activeAgentId)}`
        : `/${item.id}`;
    return (
      <li key={item.id}>
        <a
          href={href}
          onMouseEnter={() => prefetchTabChunk(item.id)}
          onFocus={() => prefetchTabChunk(item.id)}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
              return;
            }
            e.preventDefault();
            handleSelectTab(item.id);
          }}
          aria-current={!hasChildren && isActive ? 'page' : undefined}
          className={cn(
            'nav-item w-full px-2.5 py-2 rounded-lg text-[13px] flex items-center gap-2.5 transition text-left',
            isActive && !hasChildren
              ? 'bg-accent text-accent-foreground font-semibold ring-1 ring-inset ring-border'
              : isActive && hasChildren
                ? 'text-foreground font-semibold'
                : 'text-muted-foreground font-medium hover:bg-accent/60 hover:text-foreground'
          )}
        >
          <Icon
            className={cn(
              'size-4 shrink-0',
              isActive ? 'text-foreground' : 'text-muted-foreground'
            )}
            aria-hidden="true"
          />
          <span className="truncate">{item.label}</span>
        </a>
        {hasChildren && (
          <ul className="mt-0.5 ml-4 pl-2.5 border-l border-sidebar-border/80 space-y-0.5">
            {item.children!.map((child) => {
              const childActive =
                tab === child.id || (tab === 'account/byok' && child.id === 'account/byok/chat');
              const childHref = `/${child.id}`;
              return (
                <li key={child.id}>
                  <a
                    href={childHref}
                    onMouseEnter={() => prefetchTabChunk(child.id)}
                    onFocus={() => prefetchTabChunk(child.id)}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                        return;
                      }
                      e.preventDefault();
                      handleSelectTab(child.id);
                    }}
                    aria-current={childActive ? 'page' : undefined}
                    className={cn(
                      'nav-item w-full px-2.5 py-1.5 rounded-md text-xs flex items-center gap-2 transition text-left',
                      childActive
                        ? 'bg-accent text-accent-foreground font-semibold ring-1 ring-inset ring-border'
                        : 'text-muted-foreground font-medium hover:bg-accent/60 hover:text-foreground'
                    )}
                  >
                    <span className="truncate">{child.label}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </li>
    );
  };

  const renderContextNav = () => {
    const groups = 'groups' in activeContext && Array.isArray((activeContext as any).groups)
      ? ((activeContext as any).groups as Array<{ id: string; label: string; items: Array<{ id: string; label: string; icon: any }> }>)
      : null;

    return (
      <nav aria-label={activeContext.label} className="flex-1 overflow-y-auto sidebar-scroll px-2.5 py-3">
        {groups ? (
          <div className="space-y-4">
            {groups.map((group, idx) => (
              <div key={group.id} className={cn(idx > 0 && 'pt-3 border-t border-sidebar-border/70')}>
                <div className="px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                  {group.label}
                </div>
                <ul className="space-y-0.5">{group.items.map(renderNavItem)}</ul>
              </div>
            ))}
          </div>
        ) : (
          <ul className="space-y-0.5">{activeContext.items.map(renderNavItem)}</ul>
        )}
      </nav>
    );
  };

  return (
    <div className="h-screen flex flex-col bg-background overflow-hidden">
      <QuotaTopBanner
        quota={workspaceQuota}
        appMode={appMode}
        isPlus={isPlus}
        workspaceId={user?.workspaceId}
        t={t}
        onOpenQuota={() => handleSelectTab('account/quota')}
      />
      <div className="flex-1 flex min-h-0 overflow-hidden">
      {/* Mobile backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-slate-900/30 backdrop-blur-[1px] z-30 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Icon-Only Context Rail (+ Mobile Context Drawer) */}
      <aside
        id="primary-sidebar"
        className={cn(
          'fixed inset-y-0 left-0 z-40 bg-sidebar border-r border-sidebar-border flex flex-row shrink-0 transition-transform duration-200 ease-out lg:static lg:translate-x-0 lg:w-14',
          showContextSidebar ? 'w-[280px]' : 'w-14',
          mobileMenuOpen ? 'translate-x-0 shadow-xl' : '-translate-x-full'
        )}
      >
        {/* Left Icon-Only Context Rail */}
        <div
          ref={railRef}
          className={cn(
            'rail-container w-14 shrink-0 bg-muted/40 flex flex-col items-center justify-between py-3',
            showContextSidebar && 'border-r border-sidebar-border lg:border-r-0'
          )}
        >
          <div className="flex flex-col items-center gap-3 w-full">
            <button
              type="button"
              onClick={() => handleSelectTab('overview')}
              aria-label="Askmink"
              {...({ interestfor: 'rail-tip-brand' } as any)}
              className="size-9 rounded-xl bg-white border border-border/60 flex items-center justify-center shadow-xs hover:opacity-90 transition cursor-pointer overflow-hidden"
            >
              <AskminkLogo className="size-8" />
            </button>
            <div id="rail-tip-brand" popover="hint" role="tooltip" className="rail-tooltip">
              Askmink
            </div>

            <nav
              aria-label={t.contextNavLabel || 'Application contexts'}
              className="flex flex-col items-center gap-1.5 w-full px-2"
            >
              {primaryContexts.map((ctx) => {
                const Icon = ctx.icon;
                const isContextActive = activeContext.id === ctx.id;
                const tooltipId = `rail-tip-${ctx.id}`;
                return (
                  <div key={ctx.id} className="flex justify-center w-full">
                    <button
                      type="button"
                      onClick={() => handleSelectContext(ctx.id)}
                      aria-label={ctx.label}
                      aria-current={isContextActive ? 'page' : undefined}
                      {...({ interestfor: tooltipId } as any)}
                      className={cn(
                        'rail-item size-9 rounded-lg flex items-center justify-center transition cursor-pointer',
                        isContextActive
                          ? 'bg-accent text-foreground ring-1 ring-inset ring-border shadow-2xs'
                          : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground'
                      )}
                    >
                      <Icon className="size-[18px]" aria-hidden="true" />
                    </button>
                    <div id={tooltipId} popover="hint" role="tooltip" className="rail-tooltip">
                      {ctx.label}
                    </div>
                  </div>
                );
              })}
            </nav>
          </div>

          {/* Bottom of Icon Rail: Settings Context + User Avatar */}
          <div className="flex flex-col items-center gap-2 w-full px-2 pt-3 border-t border-sidebar-border/60">
            {(() => {
              const SettingsIcon = settingsContext.icon;
              const isSettingsActive = activeContext.id === settingsContext.id;
              const tooltipId = `rail-tip-${settingsContext.id}`;
              return (
                <div className="flex justify-center w-full">
                  <button
                    type="button"
                    onClick={() => handleSelectContext(settingsContext.id)}
                    aria-label={settingsContext.label}
                    aria-current={isSettingsActive ? 'page' : undefined}
                    {...({ interestfor: tooltipId } as any)}
                    className={cn(
                      'rail-item size-9 rounded-lg flex items-center justify-center transition cursor-pointer',
                      isSettingsActive
                        ? 'bg-accent text-foreground ring-1 ring-inset ring-border shadow-2xs'
                        : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground'
                    )}
                  >
                    <SettingsIcon className="size-[18px]" aria-hidden="true" />
                  </button>
                  <div id={tooltipId} popover="hint" role="tooltip" className="rail-tooltip">
                    {settingsContext.label}
                  </div>
                </div>
              );
            })()}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={user?.name || t.accountSectionLabel || 'Account'}
                  {...({ interestfor: 'rail-tip-account' } as any)}
                  className="size-9 rounded-lg flex items-center justify-center hover:bg-accent/70 data-[state=open]:bg-accent transition cursor-pointer"
                >
                  <Avatar className="size-7 rounded-lg">
                    <AvatarFallback className="rounded-lg bg-primary/10 text-primary text-[11px] font-semibold">
                      {getUserInitials(user?.name, user?.email)}
                    </AvatarFallback>
                  </Avatar>
                </button>
              </DropdownMenuTrigger>
              <div id="rail-tip-account" popover="hint" role="tooltip" className="rail-tooltip">
                {user?.name || t.accountSectionLabel || 'Account'}
              </div>

              <DropdownMenuContent
                side="right"
                align="end"
                sideOffset={10}
                className="w-[232px]"
              >
                <div className="rounded-lg bg-muted/60 px-2.5 py-2 mb-1">
                  <div className="text-xs font-semibold text-foreground truncate">
                    {user?.name || t.accountSectionLabel || 'Account'}
                  </div>
                  {user?.email && (
                    <div className="text-[11px] text-muted-foreground truncate mt-0.5">
                      {maskEmail(user.email)}
                    </div>
                  )}
                </div>

                {(workspaces.length > 1 || appMode === 'cloud') && (
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                      <Building2 className="size-3.5" aria-hidden="true" />
                      <span className="flex-1 truncate">
                        {user?.workspaceName || t.workspaceLabel || 'Workspace'}
                      </span>
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="w-56">
                      <DropdownMenuLabel className="text-[11px] text-muted-foreground">
                        {t.switchWorkspace || 'Workspaces'}
                      </DropdownMenuLabel>
                      <DropdownMenuRadioGroup
                        value={user?.workspaceId || ''}
                        onValueChange={(value) => void handleSwitchWorkspace(value)}
                      >
                        {workspaces.map((ws) => (
                          <DropdownMenuRadioItem key={ws.id} value={ws.id}>
                            <span className="flex-1 truncate">{ws.name}</span>
                            <span className="text-[10px] uppercase text-muted-foreground ml-2">
                              {ws.role}
                            </span>
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                      {appMode === 'cloud' && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onSelect={() => setShowNewWorkspaceDialog(true)}>
                            <Plus className="size-3.5" aria-hidden="true" />
                            <span>{t.newWorkspace || 'New Workspace'}</span>
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                )}

                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <Globe className="size-3.5" aria-hidden="true" />
                    <span className="flex-1 truncate">{t.language}</span>
                    <span className="text-[10px] font-semibold uppercase text-muted-foreground mr-1">
                      {lang}
                    </span>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup
                      value={lang}
                      onValueChange={(value) => {
                        if (value === 'en' || value === 'pt' || value === 'es') {
                          setLang(value);
                        }
                      }}
                    >
                      {LANGUAGE_OPTIONS.map((option) => (
                        <DropdownMenuRadioItem key={option.code} value={option.code}>
                          <span lang={option.code}>{option.label}</span>
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>

                <DropdownMenuSeparator />

                <DropdownMenuItem variant="destructive" onSelect={handleLogout}>
                  <LogOut className="size-3.5" aria-hidden="true" />
                  <span>{t.logout}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Mobile-only Context Sidebar Panel inside drawer */}
        {showContextSidebar && (
          <div className="flex-1 min-w-0 flex flex-col bg-sidebar lg:hidden">
            <div className="h-14 px-3.5 border-b border-sidebar-border flex items-center justify-between gap-2 shrink-0">
              <span className="font-semibold text-sm text-foreground truncate">
                {activeContext.label}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setMobileMenuOpen(false)}
                aria-label={t.closeMenu}
                className="shrink-0"
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
            </div>
            {renderContextNav()}
          </div>
        )}
      </aside>

      {/* Main Column: Topbar + Main Canvas */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 bg-card border-b border-border px-4 lg:px-5 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={t.openMenu}
              aria-expanded={mobileMenuOpen}
              aria-controls="primary-sidebar"
              className="lg:hidden shrink-0"
            >
              <Menu className="size-4" aria-hidden="true" />
            </Button>

            {ACCOUNT_TABS.has(tab) ? (
              <div className="text-xs text-muted-foreground truncate">
                <span className="hidden sm:inline">
                  {t.accountSectionLabel || 'Account'}
                  {currentNav?.label ? ' / ' : ''}
                </span>
                {currentNav?.label && (
                  <span className="font-semibold text-foreground">{currentNav.label}</span>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                {activeAgent ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label={`${t.activeAgent}: ${activeAgent.name}`}
                        className="h-8 px-2 rounded-lg border border-border bg-muted/40 hover:bg-accent/70 transition flex items-center gap-2 text-left max-w-[200px] sm:max-w-[240px] cursor-pointer"
                      >
                        <span
                          className="size-5 rounded-md text-white flex items-center justify-center shrink-0"
                          style={{ backgroundColor: activeAgent.primaryColor || '#2563EB' }}
                          aria-hidden="true"
                        >
                          <Bot className="size-3.5" />
                        </span>
                        <span className="text-xs font-semibold text-foreground truncate">
                          {activeAgent.name}
                        </span>
                        <ChevronsUpDown
                          className="size-3.5 text-muted-foreground shrink-0"
                          aria-hidden="true"
                        />
                      </button>
                    </DropdownMenuTrigger>

                    <DropdownMenuContent align="start" className="w-[240px]">
                      <DropdownMenuLabel>
                        {t.agentsSection} ({agents.length})
                      </DropdownMenuLabel>
                      <div className="max-h-52 overflow-y-auto sidebar-scroll space-y-0.5">
                        {agents.map((a) => {
                          const isSelected = activeAgent.id === a.id;
                          return (
                            <div key={a.id} className="flex items-center gap-1 group">
                              <DropdownMenuItem
                                onSelect={() => setActiveAgentId(a.id)}
                                className={cn(
                                  'flex-1 min-w-0 justify-between',
                                  isSelected && 'bg-accent font-semibold text-accent-foreground'
                                )}
                              >
                                <span className="truncate">{a.name}</span>
                                {isSelected && (
                                  <Check className="size-3.5 shrink-0" aria-hidden="true" />
                                )}
                              </DropdownMenuItem>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`${t.deleteAgent}: ${a.name}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setAgentPendingDelete(a);
                                }}
                                className="text-muted-foreground hover:text-destructive hover:bg-destructive/10 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 shrink-0"
                              >
                                <Trash2 className="size-3.5" aria-hidden="true" />
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onSelect={() => setShowNewAgentWizard(true)}
                        className="font-medium"
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                        <span>{t.newAgent}</span>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setShowNewAgentWizard(true)}
                  >
                    <Plus className="size-3.5" aria-hidden="true" />
                    <span>{t.newAgent}</span>
                  </Button>
                )}

                {currentNav?.label && (
                  <div className="hidden sm:flex items-center gap-2 text-xs text-muted-foreground min-w-0">
                    <span aria-hidden="true">/</span>
                    <span className="font-semibold text-foreground truncate">
                      {currentNav.label}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={() => setShowQuickJump(true)}
            className="hidden md:flex justify-between bg-muted/50 hover:bg-muted w-72 lg:w-80 text-muted-foreground font-normal"
          >
            <span className="inline-flex items-center gap-2 truncate">
              <Search className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{t.searchPlaceholder}</span>
            </span>
            <kbd className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-background border border-border text-muted-foreground">
              ⌘K
            </kbd>
          </Button>

          <div className="flex items-center gap-2 shrink-0">
            {activeAgent && (
              <Button type="button" variant="outline" onClick={() => setShowEmbed(true)}>
                <Code2 className="size-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{t.embedWidget}</span>
              </Button>
            )}
            {activeAgent && tab !== 'overview' && tab !== 'playground' && (
              <Button type="button" onClick={() => handleSelectTab('playground')}>
                <Sparkles className="size-3.5" aria-hidden="true" />
                <span>{t.openPlayground}</span>
              </Button>
            )}
          </div>
        </header>

        <div className="flex-1 flex min-h-0 overflow-hidden">
          {showContextSidebar && (
            <aside
              aria-label={activeContext.label}
              className="hidden lg:flex w-56 shrink-0 border-r border-sidebar-border bg-sidebar flex-col"
            >
              {renderContextNav()}
            </aside>
          )}

          <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative">
          {(switchingWorkspace || isTabPending) && (
            <div className="absolute top-0 inset-x-0 h-0.5 bg-muted overflow-hidden z-20" aria-hidden="true">
              <div className="bg-sync-bar h-full w-1/3 bg-primary" />
            </div>
          )}
          <Suspense fallback={<ViewLoadingFallback label={t.loadingSection} />}>
          {tab === 'account/byok' || tab === 'account/byok/chat' || tab === 'account/byok/embedding' ? (
            <SettingsByokView
              t={t}
              activeTab={tab === 'account/byok/embedding' ? 'embedding' : 'chat'}
              onTabChange={(next) =>
                handleSelectTab(
                  next === 'embedding' ? 'account/byok/embedding' : 'account/byok/chat'
                )
              }
              onAccountUpdated={() => loadAgents(activeAgent?.id)}
            />
          ) : tab === 'account/team' ? (
            <TeamView
              currentUser={user}
              appMode={appMode}
              isPlus={isPlus}
              lang={lang}
              t={t}
              onNavigate={handleSelectTab}
            />
          ) : tab === 'account/quota' ? (
            <QuotaView
              currentUser={user}
              appMode={appMode}
              isPlus={isPlus}
              activeAgentId={activeAgent?.id}
              lang={lang}
              t={t}
              onNavigate={handleSelectTab}
            />
          ) : tab === 'account/workspace' || tab === 'account/settings' ? (
            <AccountWorkspaceView
              appMode={appMode}
              isPlus={isPlus}
              t={t}
              onNavigate={handleSelectTab}
              onAccountUpdated={() => loadAgents(activeAgent?.id)}
              onWorkspaceUpdated={(updated) => {
                setUser((prev: any) => (prev ? { ...prev, workspaceName: updated.name } : prev));
                setWorkspaces((prev) =>
                  prev.map((ws) => (ws.id === updated.id ? { ...ws, name: updated.name } : ws))
                );
              }}
            />
          ) : tab === 'account/profile' ? (
            <AccountProfileView
              t={t}
              onProfileUpdated={(updated) =>
                setUser((prev: any) => (prev ? { ...prev, name: updated.name } : prev))
              }
              onNavigateToByok={() => handleSelectTab('account/byok')}
              onLogout={handleLogout}
            />
          ) : !activeAgent ? (
            <div className="flex-1 flex items-center justify-center p-6">
              <Card className="p-8 text-center max-w-md space-y-3 rounded-2xl">
                <h1 className="text-base font-semibold text-foreground">
                  {t.createFirstAgentTitle}
                </h1>
                <p className="text-xs text-muted-foreground">{t.createFirstAgentDesc}</p>
                <div className="pt-1">
                  <Button type="button" onClick={() => setShowNewAgentWizard(true)}>
                    <Plus className="size-3.5" aria-hidden="true" />
                    <span>{t.newAgent}</span>
                  </Button>
                </div>
              </Card>
            </div>
          ) : (
            <>
              {tab === 'overview' && (
                <OverviewView
                  agent={activeAgent}
                  overview={overview}
                  overviewLoading={overviewLoading}
                  overviewValidating={overviewValidating}
                  appMode={appMode}
                  isPlus={isPlus}
                  lang={lang}
                  t={t}
                  onNavigate={handleSelectTab}
                  onOpenEmbed={() => setShowEmbed(true)}
                />
              )}
              {(tab === 'workflow' || tab === 'behavior') && (
                <BehaviorView
                  section={tab === 'workflow' ? 'workflow' : 'prompt'}
                  agent={activeAgent}
                  lang={lang}
                  t={t}
                  onAgentUpdated={() => loadAgents(activeAgent.id)}
                  onDirtyChange={setHasUnsavedChanges}
                  onRegisterSave={(fn) => {
                    saveHandlerRef.current = fn;
                  }}
                />
              )}
              {tab === 'widget' && (
                <WidgetStudioView
                  agent={activeAgent}
                  lang={lang}
                  t={t}
                  canRemoveBranding={appMode !== 'cloud' || isPlus}
                  onAgentUpdated={() => loadAgents(activeAgent.id)}
                  onDirtyChange={setHasUnsavedChanges}
                  onRegisterSave={(fn) => {
                    saveHandlerRef.current = fn;
                  }}
                />
              )}
              {tab === 'playground' && (
                <PlaygroundView
                  agent={activeAgent}
                  lang={lang}
                  t={t}
                  onNavigate={handleSelectTab}
                />
              )}
              {tab === 'inbox' && (
                <InboxView
                  agent={activeAgent}
                  lang={lang}
                  t={t}
                  initialConversationId={pendingConversationId}
                  onConsumeInitialConversation={() => setPendingConversationId(null)}
                  onOpenTicket={(ticketId) => {
                    setPendingTicketId(ticketId);
                    handleSelectTab('tickets');
                  }}
                  onOpenLead={(leadId) => {
                    setPendingLeadId(leadId);
                    handleSelectTab('leads');
                  }}
                  onOpenBooking={(bookingId) => {
                    setPendingBookingId(bookingId);
                    handleSelectTab('schedule');
                  }}
                />
              )}
              {tab === 'knowledge' && (
                <KnowledgeView
                  agent={activeAgent}
                  lang={lang}
                  t={t}
                  onNavigate={handleSelectTab}
                />
              )}
              {tab === 'tools' && <ToolsMcpView agent={activeAgent} lang={lang} t={t} />}
              {tab === 'schedule' && (
                <ScheduleView
                  agent={activeAgent}
                  lang={lang}
                  t={t}
                  initialBookingId={pendingBookingId}
                  onConsumeInitialBooking={() => setPendingBookingId(null)}
                  onNavigate={handleSelectTab}
                />
              )}
              {tab === 'schedule-rules' && (
                <ScheduleRulesView agent={activeAgent} lang={lang} t={t} />
              )}
              {tab === 'products' && <ProductsView agent={activeAgent} lang={lang} t={t} />}
              {tab === 'tickets' && (
                <TicketsView
                  agent={activeAgent}
                  lang={lang}
                  t={t}
                  initialTicketId={pendingTicketId}
                  onConsumeInitialTicket={() => setPendingTicketId(null)}
                  onOpenConversation={(conversationId) => {
                    setPendingConversationId(conversationId);
                    handleSelectTab('inbox');
                  }}
                />
              )}
              {tab === 'leads' && (
                <LeadsView
                  agent={activeAgent}
                  lang={lang}
                  t={t}
                  initialLeadId={pendingLeadId}
                  onConsumeInitialLead={() => setPendingLeadId(null)}
                  onOpenConversation={(conversationId) => {
                    setPendingConversationId(conversationId);
                    handleSelectTab('inbox');
                  }}
                />
              )}
              {tab === 'ratings' && (
                <RatingsView
                  agent={activeAgent}
                  lang={lang}
                  t={t}
                  onOpenConversation={(conversationId) => {
                    setPendingConversationId(conversationId);
                    handleSelectTab('inbox');
                  }}
                />
              )}
              {tab === 'webhooks' && <WebhooksView agent={activeAgent} lang={lang} t={t} />}
            </>
          )}
          </Suspense>
          </main>
        </div>
      </div>

      {/* Unsaved changes confirmation dialog */}
      <Dialog
        open={Boolean(pendingTab)}
        onOpenChange={(open) => {
          if (!open) setPendingTab(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t.unsavedChanges || 'Alterações não salvas'}</DialogTitle>
            <DialogDescription>
              {t.unsavedChangesPrompt ||
                'Você fez alterações nesta página que ainda não foram salvas. Deseja sair mesmo assim?'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={confirmLeaveTab}
              disabled={savingPendingTab}
            >
              {t.discardChanges || 'Descartar'}
            </Button>
            <Button type="button" onClick={saveAndLeaveTab} disabled={savingPendingTab}>
              {savingPendingTab && <Spinner size="xs" decorative />}
              <span>{savingPendingTab ? t.saving || 'Saving...' : t.save || 'Save'}</span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* New Workspace Dialog (Cloud Mode) */}
      <Dialog
        open={showNewWorkspaceDialog}
        onOpenChange={(open) => {
          setShowNewWorkspaceDialog(open);
          if (!open) setNewWorkspaceName('');
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t.newWorkspace || 'Create Workspace'}</DialogTitle>
            <DialogDescription>
              {t.newWorkspaceDesc ||
                'Create a new isolated workspace (tenant) with its own agents, knowledge base, and team.'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateWorkspace} className="space-y-4 pt-1">
            <div className="space-y-1.5">
              <Label htmlFor="new-workspace-name">{t.authWorkspaceName || 'Workspace Name'}</Label>
              <Input
                id="new-workspace-name"
                value={newWorkspaceName}
                onChange={(e) => setNewWorkspaceName(e.target.value)}
                placeholder={t.authWorkspacePh || 'Acme Corp'}
                required
                minLength={2}
                maxLength={100}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowNewWorkspaceDialog(false)}
                disabled={creatingWorkspace}
              >
                {t.cancel || 'Cancel'}
              </Button>
              <Button type="submit" disabled={creatingWorkspace}>
                {creatingWorkspace && <Spinner size="xs" decorative />}
                <span>{creatingWorkspace ? t.saving || 'Creating...' : t.create || 'Create'}</span>
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* New Agent Essential Onboarding Modal */}
      {showNewAgentWizard && (
        <Suspense fallback={null}>
          <AgentOnboardingFlow
            mode="new-agent"
            open={showNewAgentWizard}
            user={user}
            lang={lang}
            t={t}
            onClose={() => setShowNewAgentWizard(false)}
            onCreated={async (created) => {
              await loadAgents(created.id);
              handleSelectTab('overview');
            }}
          />
        </Suspense>
      )}

      {/* Delete Agent Confirmation (shadcn AlertDialog) */}
      <AlertDialog
        open={Boolean(agentPendingDelete)}
        onOpenChange={(open) => {
          if (!open) setAgentPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          {agentPendingDelete && (
            <>
              <div className="flex items-start gap-3">
                <span
                  className="size-9 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0"
                  aria-hidden="true"
                >
                  <Trash2 className="size-4" />
                </span>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t.deleteAgentTitle}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {t.deleteAgentWarning}{' '}
                    <strong className="text-foreground">{agentPendingDelete.name}</strong>{' '}
                    {t.deleteAgentWarningSuffix}
                  </AlertDialogDescription>
                </AlertDialogHeader>
              </div>
              <AlertDialogFooter>
                <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
                <AlertDialogAction
                  disabled={deletingAgent}
                  onClick={(e) => {
                    e.preventDefault();
                    confirmDeleteAgent();
                  }}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                >
                  {deletingAgent && <Spinner size="xs" decorative />}
                  <span>{deletingAgent ? t.deleting : t.confirmDelete}</span>
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>

      {/* Embed Widget Modal (shadcn Dialog) */}
      <Dialog open={showEmbed} onOpenChange={setShowEmbed}>
        <DialogContent
          className="max-w-2xl overflow-hidden"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          {activeAgent && (
            <>
              <DialogHeader className="gap-2">
                <DialogTitle>{t.embedWidget}</DialogTitle>
                <DialogDescription>{t.embedInstructions}</DialogDescription>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 rounded px-1 -mx-1 py-0.5 w-fit cursor-pointer"
                  onClick={() => {
                    setShowEmbed(false);
                    handleSelectTab('account/workspace');
                  }}
                >
                  <Globe className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.configureAllowedDomains || 'Configure Allowed Domains'}</span>
                </button>
              </DialogHeader>

              <div className="min-w-0 rounded-xl border border-zinc-800 bg-[#0d1117] overflow-hidden shadow-sm">
                <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-zinc-800/80 bg-[#161b22]">
                  <div className="flex items-center gap-2">
                    <span className="flex items-center gap-1.5" aria-hidden="true">
                      <span className="size-2.5 rounded-full bg-zinc-700" />
                      <span className="size-2.5 rounded-full bg-zinc-700" />
                      <span className="size-2.5 rounded-full bg-zinc-700" />
                    </span>
                    <span className="text-[11px] font-mono font-medium uppercase tracking-wider text-zinc-400">
                      HTML
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => handleCopySnippet(embedSnippet)}
                    className="bg-white/10 hover:bg-white/20 text-zinc-100 hover:text-white"
                  >
                    {copiedSnippet ? (
                      <Check className="size-3 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <Copy className="size-3" aria-hidden="true" />
                    )}
                    <span>{copiedSnippet ? t.copied : t.copySnippet}</span>
                  </Button>
                </div>
                <pre className="p-4 text-[13px] leading-relaxed font-mono overflow-x-auto">
                  <code className="flex flex-wrap items-center gap-x-1.5">
                    <span>
                      <span className="text-zinc-500">&lt;</span>
                      <span className="text-rose-400">script</span>
                    </span>
                    <span className="whitespace-nowrap">
                      <span className="text-amber-300">src</span>
                      <span className="text-zinc-400">=</span>
                      <span className="text-emerald-400">
                        &quot;{window.location.origin}/widget.js&quot;
                      </span>
                    </span>
                    <span className="whitespace-nowrap">
                      <span className="text-amber-300">data-agent</span>
                      <span className="text-zinc-400">=</span>
                      <span className="text-emerald-400">&quot;{activeAgent.id}&quot;</span>
                      <span className="text-zinc-500">&gt;&lt;/</span>
                      <span className="text-rose-400">script</span>
                      <span className="text-zinc-500">&gt;</span>
                    </span>
                  </code>
                </pre>
              </div>

              <div className="min-w-0 rounded-xl border border-zinc-800 bg-[#0d1117] overflow-hidden">
                <div className="px-3.5 py-1.5 border-b border-zinc-800/80 bg-[#161b22]">
                  <span className="text-[11px] font-mono font-medium uppercase tracking-wider text-zinc-400">
                    JS API
                  </span>
                </div>
                <pre className="p-3.5 text-xs leading-relaxed font-mono overflow-x-auto space-y-1">
                  <div>
                    <span className="text-sky-400">window</span>
                    <span className="text-zinc-400">.</span>
                    <span className="text-zinc-100">Askmink</span>
                    <span className="text-zinc-400">.</span>
                    <span className="text-violet-400">identify</span>
                    <span className="text-zinc-400">(</span>
                    <span className="text-amber-300">signedJwt</span>
                    <span className="text-zinc-400">)</span>
                  </div>
                  <div>
                    <span className="text-sky-400">window</span>
                    <span className="text-zinc-400">.</span>
                    <span className="text-zinc-100">Askmink</span>
                    <span className="text-zinc-400">.</span>
                    <span className="text-violet-400">setContext</span>
                    <span className="text-zinc-400">({'{ '}</span>
                    <span className="text-emerald-400">...</span>
                    <span className="text-zinc-400">{' }'})</span>
                  </div>
                  <div>
                    <span className="text-sky-400">window</span>
                    <span className="text-zinc-400">.</span>
                    <span className="text-zinc-100">Askmink</span>
                    <span className="text-zinc-400">.</span>
                    <span className="text-violet-400">open</span>
                    <span className="text-zinc-400">()</span>
                  </div>
                </pre>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Quick Jump Command Dialog (shadcn CommandDialog, Cmd/Ctrl+K) */}
      <CommandDialog
        open={showQuickJump}
        onOpenChange={setShowQuickJump}
        title={t.quickJump}
        description={t.quickJumpSections}
      >
        <CommandInput placeholder={t.quickJump} />
        <CommandList>
          <CommandEmpty>{t.quickJumpEmpty}</CommandEmpty>
          <CommandGroup heading={t.quickJumpSections}>
            {allNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <CommandItem
                  key={item.id}
                  value={item.label}
                  onSelect={() => {
                    handleSelectTab(item.id);
                    setShowQuickJump(false);
                  }}
                >
                  <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span>{item.label}</span>
                </CommandItem>
              );
            })}
          </CommandGroup>
          {agents.length > 0 && (
            <CommandGroup heading={t.agentsSection}>
              {agents.map((a) => (
                <CommandItem
                  key={a.id}
                  value={String(a.name || a.id)}
                  onSelect={() => {
                    setActiveAgentId(a.id);
                    setShowQuickJump(false);
                  }}
                  className="justify-between"
                >
                  <span className="inline-flex items-center gap-2 truncate">
                    <Bot className="size-4 text-muted-foreground" aria-hidden="true" />
                    <span className="truncate">{a.name}</span>
                  </span>
                  {activeAgent?.id === a.id && (
                    <Check className="size-3.5 text-foreground" aria-hidden="true" />
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </CommandDialog>
      </div>
    </div>
  );
}
