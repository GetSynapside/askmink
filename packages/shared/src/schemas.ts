import { z } from 'zod';

export const SUPPORTED_LANGUAGES = ['en', 'pt', 'es'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export const AI_PROVIDERS = [
  'vercel-ai-gateway',
  'openai',
  'anthropic',
  'google',
  'openrouter',
  'openai-compatible',
  'mock',
] as const;
export type AIProvider = (typeof AI_PROVIDERS)[number];

export const PROVIDER_PURPOSES = ['chat', 'embedding'] as const;
export type ProviderPurpose = (typeof PROVIDER_PURPOSES)[number];

export const REASONING_EFFORT_LEVELS = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] as const;
export type ReasoningEffort = (typeof REASONING_EFFORT_LEVELS)[number];
export const ReasoningEffortSchema = z.enum(REASONING_EFFORT_LEVELS);

export interface ModelPricing {
  inputPerMillion?: number | null;
  outputPerMillion?: number | null;
  cacheReadPerMillion?: number | null;
  cacheWritePerMillion?: number | null;
}

export interface ModelReasoningInfo {
  supported: boolean;
  type?: 'effort' | 'toggle' | 'budget';
  levels?: ReasoningEffort[];
}

export interface ModelDetails {
  id: string;
  name?: string;
  description?: string;
  contextWindow?: number | null;
  maxOutputTokens?: number | null;
  inputModalities?: string[];
  outputModalities?: string[];
  capabilities?: string[];
  pricing?: ModelPricing | null;
  reasoning?: ModelReasoningInfo | null;
  freeTier?: boolean;
}

export const WEBHOOK_EVENTS = [
  'ticket.created',
  'booking.created',
  'lead.captured',
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export const DEFAULT_MODELS = {
  gatewayBaseUrl: 'https://ai-gateway.vercel.sh/v1',
} as const;

export const INDEXED_EMBEDDING_DIMENSIONS = [768, 1024, 1536] as const;

const COMMON_WEAK_PASSWORDS = new Set([
  '12345678',
  '123456789',
  '1234567890',
  'password',
  'password123',
  'qwertyui',
  'qwerty123',
  'admin123',
  'askmink123',
  'letmein1',
  'welcome1',
]);

// Strong password policy: min 8 chars (12+ recommended), max 128, all characters allowed
export const PasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(128, 'Password must be at most 128 characters long')
  .refine(
    (pw) => !COMMON_WEAK_PASSWORDS.has(pw.toLowerCase()) && !/^(.)\1+$/.test(pw),
    'Password is too common or repetitive; choose a stronger password'
  );

export const SignupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(255).toLowerCase(),
  password: PasswordSchema,
  workspaceName: z.string().trim().min(2).max(100).optional(),
});

export const LoginSchema = z.object({
  email: z.string().trim().email().max(255).toLowerCase(),
  password: z.string().min(1).max(128),
});

export const WORKSPACE_ROLES = ['owner', 'admin', 'member'] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

export const INVITABLE_ROLES = ['admin', 'member'] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

export const CreateInvitationSchema = z.object({
  email: z
    .union([z.literal(''), z.string().trim().email().max(255).toLowerCase()])
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  role: z.enum(INVITABLE_ROLES).default('member'),
  expiresInDays: z.number().int().min(1).max(30).default(7),
});

export const PreviewInvitationSchema = z.object({
  token: z.string().trim().min(16).max(256),
});

export const AcceptInvitationLocalSchema = z.object({
  token: z.string().trim().min(16).max(256),
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(255).toLowerCase(),
  password: PasswordSchema,
});

export const AcceptInvitationCloudSchema = z.object({
  token: z.string().trim().min(16).max(256),
});

export const UpdateMemberRoleSchema = z.object({
  role: z.enum(INVITABLE_ROLES),
});

export const CreateWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(100),
});

export const DEFAULT_ALLOWED_DOMAINS = [
  'http://127.0.0.1:3000',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  'http://localhost:5173',
] as const;

export const DEFAULT_SYSTEM_PROMPTS_BY_LANG: Record<SupportedLanguage, string> = {
  en: 'You are Askmink, a helpful AI sales and support agent. Answer accurately using the knowledge base, cite sources when applicable, and use tools when helpful.',
  pt: 'Você é o assistente de IA da Askmink para vendas e suporte. Responda com precisão usando a base de conhecimento, cite fontes quando aplicável e utilize as ferramentas disponíveis quando útil.',
  es: 'Eres el asistente de IA de Askmink para ventas y soporte. Responde con precisión usando la base de conocimiento, cita fuentes cuando corresponda y utiliza las herramientas disponibles cuando sea útil.',
};

export const DEFAULT_WELCOME_BY_LANG: Record<SupportedLanguage, string> = {
  en: 'Hi! How can I help you today?',
  pt: 'Olá! Como posso ajudar você hoje?',
  es: '¡Hola! ¿Cómo puedo ayudarte hoy?',
};

export const FREE_PLAN_LIMITS = {
  maxMonthlyConversations: 500,
  maxKnowledgeSources: 50,
  maxTeamMembers: 3,
} as const;

export type PlanLimits = typeof FREE_PLAN_LIMITS;

export interface WorkspaceQuotaSummary {
  mode: 'cloud' | 'self-hosted';
  isPlus: boolean;
  plan: 'free' | 'plus' | 'self-hosted';
  period: {
    start: string;
    resetsAt: string;
  };
  conversations: {
    used: number;
    limit: number | null;
    remaining: number | null;
    excludesPlayground: true;
  };
  team: {
    members: number;
    pendingInvitations: number;
    usedSlots: number;
    limit: number | null;
    remaining: number | null;
  };
  knowledgeSources: {
    used: number;
    limit: number | null;
    remaining: number | null;
  };
}

export const LAUNCHER_ICONS = ['sparkles', 'message', 'bot', 'headphones', 'zap'] as const;
export type LauncherIcon = (typeof LAUNCHER_ICONS)[number];

export const WidgetAppearanceConfigSchema = z.object({
  position: z.enum(['bottom-right', 'bottom-left']).default('bottom-right'),
  theme: z.enum(['light', 'dark']).default('light'),
  launcherStyle: z.enum(['icon', 'pill']).default('icon'),
  launcherIcon: z.enum(LAUNCHER_ICONS).default('sparkles'),
  launcherLabel: z.string().trim().max(40).default(''),
  cornerStyle: z.enum(['rounded', 'classic', 'sharp']).default('rounded'),
});
export type WidgetAppearanceConfig = z.infer<typeof WidgetAppearanceConfigSchema>;

export const CreateAgentSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().max(500).optional().default(''),
  defaultLanguage: z.enum(SUPPORTED_LANGUAGES).default('en'),
  systemPrompt: z.string().max(8000).default(DEFAULT_SYSTEM_PROMPTS_BY_LANG.en),
  welcomeMessage: z.string().max(500).default(DEFAULT_WELCOME_BY_LANG.en),
  starterPrompts: z.array(z.string().trim().min(1).max(200)).max(6).default([]),
  allowedDomains: z
    .array(z.string().trim().min(1).max(255).refine(isValidHttpUrl, 'Allowed domain must be a valid http(s) origin'))
    .default([...DEFAULT_ALLOWED_DOMAINS]),
  maxMessagesPerConversation: z.number().int().min(5).max(500).default(50),
  requireSignedSession: z.boolean().default(false),
  showBranding: z.boolean().default(true),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#2563EB'),
  widgetConfig: WidgetAppearanceConfigSchema.optional(),
  chatProviderKeyId: z.string().uuid().nullable().optional(),
  chatModel: z.string().trim().min(1).max(200).optional(),
  chatReasoningEffort: ReasoningEffortSchema.nullable().optional(),
  embeddingProviderKeyId: z.string().uuid().nullable().optional(),
  embeddingModel: z.string().trim().min(1).max(200).optional(),
});

export const UpdateAgentSchema = CreateAgentSchema.partial().extend({
  confirmReindex: z.boolean().optional(),
});

export const UpdateAccountAiSettingsSchema = z.object({
  chatProviderKeyId: z.string().uuid().nullable().optional(),
  chatModel: z.string().trim().min(1).max(200).optional(),
  chatReasoningEffort: ReasoningEffortSchema.nullable().optional(),
  embeddingProviderKeyId: z.string().uuid().nullable().optional(),
  embeddingModel: z.string().trim().min(1).max(200).optional(),
  confirmReindex: z.boolean().optional(),
});

export const UpdateAccountSettingsSchema = z.object({
  allowedDomains: z
    .array(z.string().trim().min(1).max(255).refine(isValidHttpUrl, 'Allowed domain must be a valid http(s) origin'))
    .max(100),
});

export const UpdateAccountProfileSchema = z.object({
  name: z.string().trim().min(2).max(100),
  workspaceName: z.string().trim().min(2).max(100).optional(),
});

export const UpdateWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(100),
});

export const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: PasswordSchema,
});

export const CreateProviderKeySchema = z.object({
  provider: z.enum(AI_PROVIDERS),
  purpose: z.enum(PROVIDER_PURPOSES),
  label: z.string().trim().min(2).max(100),
  apiKey: z.string().trim().min(1).max(1000),
  baseUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === '' || isValidHttpUrl(v), 'Must be a valid http:// or https:// URL')
    .optional(),
  defaultModel: z.string().trim().max(200).optional(),
  enabledModels: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
  activate: z.boolean().optional(),
});

export const UpdateProviderKeySchema = z.object({
  label: z.string().trim().min(2).max(100).optional(),
  apiKey: z.string().trim().min(1).max(1000).optional(),
  baseUrl: z
    .union([
      z.literal(''),
      z.null(),
      z.string().trim().max(500).refine(isValidHttpUrl, 'Must be a valid http:// or https:// URL'),
    ])
    .optional(),
  defaultModel: z.string().trim().min(1).max(200).optional(),
  enabledModels: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
});

export const DiscoverProviderModelsSchema = z.object({
  provider: z.enum(AI_PROVIDERS),
  purpose: z.enum(PROVIDER_PURPOSES),
  apiKey: z.string().trim().min(1).max(1000).optional(),
  keyId: z.string().uuid().optional(),
  baseUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === '' || isValidHttpUrl(v), 'Must be a valid http:// or https:// URL')
    .optional(),
});

type GlobalWithURL = typeof globalThis & {
  URL?: new (input: string) => { protocol: string; hostname?: string; username?: string; password?: string };
};

function isValidHttpUrl(value: string): boolean {
  if (/[\u0000-\u001f\u007f]/.test(value) || !/^https?:\/\//i.test(value)) {
    return false;
  }
  const URLCtor = (globalThis as GlobalWithURL).URL;
  if (typeof URLCtor === 'function') {
    try {
      const parsed = new URLCtor(value);
      return (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        Boolean(parsed.hostname) &&
        !parsed.username &&
        !parsed.password
      );
    } catch {
      return false;
    }
  }
  return /^https?:\/\/[^/\s]+/i.test(value);
}

const HttpUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(1000)
  .refine(isValidHttpUrl, 'Must be a valid http:// or https:// URL without credentials');

export const OptionalHttpSourceUrlSchema = z
  .union([
    z.literal(''),
    z
      .string()
      .trim()
      .min(1)
      .max(1000)
      .refine(isValidHttpUrl, 'Must be a valid http:// or https:// URL'),
  ])
  .optional();

export const CreateKnowledgeTextSchema = z.object({
  title: z.string().trim().min(2).max(200),
  content: z.string().trim().min(10).max(200_000),
  sourceUrl: OptionalHttpSourceUrlSchema,
});

export const KNOWLEDGE_SYNC_INTERVALS = ['manual', 'daily', 'weekly'] as const;
export type KnowledgeSyncInterval = (typeof KNOWLEDGE_SYNC_INTERVALS)[number];

export const UpdateKnowledgeSourceSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  content: z.string().trim().min(10).max(200_000).optional(),
  sourceUrl: OptionalHttpSourceUrlSchema,
  syncInterval: z.enum(KNOWLEDGE_SYNC_INTERVALS).optional(),
});

export const CreateKnowledgeUrlSchema = z.object({
  url: HttpUrlSchema,
  title: z.string().trim().max(200).optional(),
  crawlType: z.enum(['url', 'sitemap', 'llms_txt']).default('url'),
  maxPages: z.number().int().min(1).max(50).default(10),
  syncInterval: z.enum(KNOWLEDGE_SYNC_INTERVALS).default('manual'),
});

export const DebugKnowledgeSchema = z.object({
  query: z.string().trim().min(1).max(1000),
  limit: z.number().int().min(1).max(20).default(6),
});

export const HttpToolParamSchema = z.object({
  name: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/),
  type: z.enum(['string', 'number', 'boolean']),
  description: z.string().max(300),
  required: z.boolean().default(true),
  location: z.enum(['query', 'body', 'path', 'header']).default('body'),
  sessionClaim: z
    .string()
    .regex(/^[a-zA-Z_][a-zA-Z0-9_.]*$/)
    .optional(),
});
export type HttpToolParam = z.infer<typeof HttpToolParamSchema>;

export const CreateToolSchema = z.object({
  name: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{1,63}$/),
  description: z.string().trim().min(5).max(1000),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH']).default('GET'),
  url: HttpUrlSchema,
  headers: z.record(z.string(), z.string()).default({}),
  parameters: z.array(HttpToolParamSchema).default([]),
  requiresConfirmation: z.boolean().default(false),
  enabled: z.boolean().default(true),
});

export const UpdateToolSchema = CreateToolSchema.partial();

export const TestToolSchema = z.object({
  args: z.record(z.string(), z.unknown()).default({}),
  mockSession: z.record(z.string(), z.unknown()).optional(),
});

export const CreateMcpServerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  url: HttpUrlSchema,
  headers: z.record(z.string(), z.string()).default({}),
  enabled: z.boolean().default(true),
});

export const CreateProductSchema = z.object({
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().min(5).max(1000),
  priceLabel: z.string().trim().min(1).max(60),
  checkoutUrl: HttpUrlSchema,
  imageUrl: z
    .string()
    .trim()
    .max(1000)
    .refine((v) => v === '' || isValidHttpUrl(v), 'Must be a valid http:// or https:// URL')
    .optional(),
  badge: z.string().trim().max(40).optional().default(''),
  active: z.boolean().default(true),
});

export const UpdateProductSchema = CreateProductSchema.partial();

export const AvailabilityRuleSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  slotDurationMinutes: z.number().int().min(15).max(180).default(30),
  timezone: z.string().min(2).max(100).default('UTC'),
  enabled: z.boolean().default(true),
});

export const AvailabilityBlockSchema = z
  .object({
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
    reason: z.string().max(255).optional().default(''),
  })
  .refine((d) => new Date(d.endsAt) > new Date(d.startsAt), {
    message: 'Block end time must be after start time',
    path: ['endsAt'],
  });

export const CreateBookingSchema = z
  .object({
    conversationId: z.string().uuid().optional(),
    conversationToken: z.string().min(16).max(512).optional(),
    visitorName: z.string().trim().min(2).max(120),
    visitorEmail: z.string().trim().email().max(255).toLowerCase(),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
    timezone: z.string().min(2).max(100).default('UTC'),
    notes: z.string().max(2000).optional().default(''),
  })
  .refine((d) => new Date(d.endsAt) > new Date(d.startsAt), {
    message: 'Booking end time must be after start time',
    path: ['endsAt'],
  });

export const CreateTicketSchema = z.object({
  conversationId: z.string().uuid().optional(),
  conversationToken: z.string().min(16).max(512).optional(),
  visitorEmail: z.string().trim().email().max(255).toLowerCase(),
  subject: z.string().trim().min(3).max(200),
  summary: z.string().trim().min(5).max(4000),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
});

export const UpdateTicketSchema = z.object({
  status: z.enum(['open', 'resolved']).optional(),
  priority: z.enum(['low', 'medium', 'high']).optional(),
});

export const CreateLeadSchema = z.object({
  conversationId: z.string().uuid().optional(),
  conversationToken: z.string().min(16).max(512).optional(),
  name: z.string().trim().max(120).optional().default(''),
  email: z.string().trim().email().max(255).toLowerCase(),
  interest: z.string().max(500).optional().default(''),
  metadata: z.record(z.string(), z.unknown()).optional().default({}),
});

export const CreateWebhookSchema = z.object({
  url: HttpUrlSchema,
  secret: z.string().min(16).max(256),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1),
  active: z.boolean().default(true),
});

export const WidgetChatRequestSchema = z.object({
  conversationId: z.string().uuid().optional(),
  conversationToken: z.string().min(16).max(512).optional(),
  message: z.string().trim().min(1).max(4000),
  pageUrl: z.string().max(2000).optional().default('/'),
  language: z.enum(SUPPORTED_LANGUAGES).optional(),
  sessionJwt: z.string().max(4096).optional(),
  context: z
    .record(z.string(), z.unknown())
    .refine((obj) => JSON.stringify(obj).length <= 4096, 'Context payload exceeds 4KB limit')
    .optional()
    .default({}),
  confirmedToolCallId: z.string().uuid().optional(),
});

export interface Citation {
  index?: number;
  sourceId: string;
  title: string;
  url?: string;
  snippet: string;
  score: number;
}

export type GenerativeUICard =
  | {
      type: 'booking_slots';
      title: string;
      timezone: string;
      slots: Array<{ startsAt: string; endsAt: string; label: string }>;
    }
  | {
      type: 'booking_confirmed';
      bookingId: string;
      visitorName: string;
      startsAt: string;
      endsAt: string;
      icsDownloadUrl: string;
    }
  | {
      type: 'product_card';
      productId: string;
      name: string;
      description: string;
      priceLabel: string;
      checkoutUrl: string;
      badge?: string;
    }
  | {
      type: 'ticket_card';
      ticketId: string;
      subject: string;
      status: 'open' | 'resolved';
      summary: string;
    }
  | {
      type: 'diagnostic_card';
      toolName: string;
      status: 'success' | 'warning' | 'error';
      summary: string;
      details?: Record<string, unknown>;
    }
  | {
      type: 'confirmation_request';
      toolCallId: string;
      toolName: string;
      description: string;
      args: Record<string, unknown>;
    }
  | {
      type: 'rating_request';
      title?: string;
      subtitle?: string;
    };

export interface MessagePart {
  type: 'text' | 'citation' | 'ui_card' | 'tool_call';
  text?: string;
  citations?: Citation[];
  card?: GenerativeUICard;
  toolName?: string;
  toolResult?: unknown;
}

export const WidgetFeedbackSchema = z.object({
  conversationId: z.string().uuid(),
  conversationToken: z.string().min(16).max(512),
  messageId: z.string().uuid().optional(),
  feedback: z.enum(['up', 'down']).optional(),
  rating: z.number().int().min(1).max(5).optional(),
  ratingComment: z.string().trim().max(1000).optional(),
});

export const WidgetHandoffSchema = z.object({
  conversationId: z.string().uuid(),
  conversationToken: z.string().min(16).max(512),
  visitorName: z.string().trim().max(120).optional(),
  visitorEmail: z.string().trim().email().max(255).optional(),
  reason: z.string().trim().max(1000).optional(),
});

export const HumanReplySchema = z.object({
  content: z.string().trim().min(1).max(5000),
  resolve: z.boolean().optional(),
});

export const CreateApiKeySchema = z.object({
  name: z.string().trim().min(2).max(100),
  scopes: z.array(z.enum(['chat', 'knowledge', 'read', 'write', 'mcp'])).min(1).default(['chat', 'read', 'mcp']),
});
