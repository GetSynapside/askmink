import { Fragment, render, type ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { WIDGET_CSS } from './styles';

type Lang = 'en' | 'pt' | 'es';

interface Citation {
  sourceId: string;
  title: string;
  url?: string;
}

interface UICard {
  type: string;
  [key: string]: any;
}

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant' | 'human';
  text: string;
  citations?: Citation[];
  cards?: UICard[];
  feedback?: 'up' | 'down' | null;
  senderName?: string | null;
}

type LauncherIcon = 'sparkles' | 'message' | 'bot' | 'headphones' | 'zap';

interface WidgetAppearance {
  position?: 'bottom-right' | 'bottom-left';
  theme?: 'light' | 'dark';
  launcherStyle?: 'icon' | 'pill';
  launcherIcon?: LauncherIcon;
  launcherLabel?: string;
  cornerStyle?: 'rounded' | 'classic' | 'sharp';
}

interface WidgetConfig {
  id: string;
  name: string;
  defaultLanguage: Lang;
  welcomeMessage: string;
  starterPrompts?: string[];
  primaryColor: string;
  showBranding: boolean;
  widgetConfig?: WidgetAppearance;
}

interface I18NStrings {
  online: string;
  placeholder: string;
  send: string;
  book: string;
  checkout: string;
  downloadIcs: string;
  confirmAction: string;
  cancel: string;
  namePh: string;
  emailPh: string;
  powered: string;
  welcome: string;
  close: string;
  openLauncher: string;
  closeLauncher: string;
  chatDialogLabel: string;
  thinking: string;
  errorOrigin: string;
  errorRateLimit: string;
  errorGeneric: string;
  copy: string;
  copied: string;
  clearChat: string;
  talkHuman: string;
  humanRequested: string;
  humanAgent: string;
  handoffReasonPh: string;
  handoffSubmit: string;
  rateConversation: string;
  thanksRating: string;
}

const I18N: Record<Lang, I18NStrings> = {
  en: {
    online: 'Online',
    placeholder: 'Ask a question...',
    send: 'Send',
    book: 'Confirm booking',
    checkout: 'Proceed to checkout',
    downloadIcs: 'Download .ics',
    confirmAction: 'Confirm action',
    cancel: 'Cancel',
    namePh: 'Your name',
    emailPh: 'Your email',
    powered: 'Powered by Askmink',
    welcome: 'Hi! How can I help you today?',
    close: 'Close',
    openLauncher: 'Open Askmink',
    closeLauncher: 'Close Askmink',
    chatDialogLabel: 'Askmink Chat',
    thinking: 'Typing...',
    errorOrigin: 'This domain is not authorized to use this assistant.',
    errorRateLimit: 'Too many messages right now. Please wait a moment and try again.',
    errorGeneric: 'Sorry, I could not respond right now. Please try again.',
    copy: 'Copy',
    copied: 'Copied',
    clearChat: 'New chat',
    talkHuman: 'Human',
    humanRequested: 'Human support requested. A team member will reply here shortly.',
    humanAgent: 'Support Agent',
    handoffReasonPh: 'How can our team help?',
    handoffSubmit: 'Request human',
    rateConversation: 'Rate this chat',
    thanksRating: 'Thanks for your feedback!',
  },
  pt: {
    online: 'Online',
    placeholder: 'Digite sua dúvida...',
    send: 'Enviar',
    book: 'Confirmar agendamento',
    checkout: 'Ir para checkout',
    downloadIcs: 'Baixar .ics',
    confirmAction: 'Confirmar ação',
    cancel: 'Cancelar',
    namePh: 'Seu nome',
    emailPh: 'Seu e-mail',
    powered: 'Desenvolvido com Askmink',
    welcome: 'Olá! Como posso ajudar você hoje?',
    close: 'Fechar',
    openLauncher: 'Abrir Askmink',
    closeLauncher: 'Fechar Askmink',
    chatDialogLabel: 'Chat Askmink',
    thinking: 'Digitando...',
    errorOrigin: 'Este domínio não está autorizado a usar este assistente.',
    errorRateLimit: 'Muitas mensagens em seguida. Aguarde um instante e tente novamente.',
    errorGeneric: 'Desculpe, não foi possível responder agora. Tente novamente.',
    copy: 'Copiar',
    copied: 'Copiado',
    clearChat: 'Nova conversa',
    talkHuman: 'Humano',
    humanRequested: 'Atendimento humano solicitado. Um membro da equipe responderá aqui em breve.',
    humanAgent: 'Atendente',
    handoffReasonPh: 'Como nossa equipe pode ajudar?',
    handoffSubmit: 'Chamar atendente',
    rateConversation: 'Avalie o atendimento',
    thanksRating: 'Obrigado pela avaliação!',
  },
  es: {
    online: 'En línea',
    placeholder: 'Escribe tu pregunta...',
    send: 'Enviar',
    book: 'Confirmar reserva',
    checkout: 'Ir al checkout',
    downloadIcs: 'Descargar .ics',
    confirmAction: 'Confirmar acción',
    cancel: 'Cancelar',
    namePh: 'Tu nombre',
    emailPh: 'Tu correo',
    powered: 'Impulsado por Askmink',
    welcome: '¡Hola! ¿Cómo puedo ayudarte hoy?',
    close: 'Cerrar',
    openLauncher: 'Abrir Askmink',
    closeLauncher: 'Cerrar Askmink',
    chatDialogLabel: 'Chat de Askmink',
    thinking: 'Escribiendo...',
    errorOrigin: 'Este dominio no está autorizado para usar este asistente.',
    errorRateLimit: 'Demasiados mensajes seguidos. Espera un momento e inténtalo de nuevo.',
    errorGeneric: 'Lo siento, no pude responder en este momento. Inténtalo de nuevo.',
    copy: 'Copiar',
    copied: 'Copiado',
    clearChat: 'Nueva charla',
    talkHuman: 'Humano',
    humanRequested: 'Atención humana solicitada. Un agente responderá aquí pronto.',
    humanAgent: 'Agente',
    handoffReasonPh: '¿Cómo puede ayudar nuestro equipo?',
    handoffSubmit: 'Solicitar agente',
    rateConversation: 'Califica este chat',
    thanksRating: '¡Gracias por tu calificación!',
  },
};

function normalizeLang(raw?: string | null): Lang | null {
  const v = (raw || '').trim().toLowerCase();
  if (!v) return null;
  if (v === 'pt' || v.startsWith('pt-') || v.startsWith('pt_')) return 'pt';
  if (v === 'es' || v.startsWith('es-') || v.startsWith('es_')) return 'es';
  if (v === 'en' || v.startsWith('en-') || v.startsWith('en_')) return 'en';
  return null;
}

function resolveLanguage(dataLang?: Lang | null, cfgLang?: string | null): Lang {
  return (
    dataLang ||
    normalizeLang(cfgLang) ||
    normalizeLang(typeof document !== 'undefined' ? document.documentElement.lang : '') ||
    normalizeLang(typeof navigator !== 'undefined' ? navigator.language : '') ||
    'en'
  );
}

function parseSafeHttpUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('//') || /[\u0000-\u001F\u007F]/.test(trimmed)) return null;
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname.length > 0
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}

function isSafeHttpUrl(rawUrl: unknown): rawUrl is string {
  return parseSafeHttpUrl(rawUrl) !== null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

class WidgetFriendlyError extends Error {}

function mapStatusError(status: number, t: I18NStrings): string {
  if (status === 401 || status === 403) return t.errorOrigin;
  if (status === 429) return t.errorRateLimit;
  return t.errorGeneric;
}

async function parseJsonSafe(res: Response): Promise<any> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function dedupeCards(cards?: UICard[]): UICard[] {
  if (!cards || cards.length === 0) return [];
  const seenProductIds = new Set<string>();
  return cards.filter((card) => {
    if (card.type !== 'product_card') return true;
    const pid = typeof card.productId === 'string' ? card.productId.trim() : '';
    if (!pid) return true;
    if (seenProductIds.has(pid)) return false;
    seenProductIds.add(pid);
    return true;
  });
}

function parseInline(text: string, depth = 0): ComponentChildren[] {
  if (!text || depth > 6) return [text];
  const out: ComponentChildren[] = [];
  let buf = '';
  let i = 0;

  const flush = () => {
    if (buf) {
      out.push(buf);
      buf = '';
    }
  };

  while (i < text.length) {
    const ch = text[i];

    // 1. Inline code: `...`
    if (ch === '`') {
      const end = text.indexOf('`', i + 1);
      if (end > i + 1) {
        flush();
        out.push(<code key={`c-${i}`}>{text.slice(i + 1, end)}</code>);
        i = end + 1;
        continue;
      }
    }

    // 2. Links: [label](url) with balanced parentheses in url
    if (ch === '[') {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket > i + 1 && text[closeBracket + 1] === '(') {
        let pDepth = 1;
        let j = closeBracket + 2;
        while (j < text.length && pDepth > 0) {
          const uc = text[j];
          if (uc === '\n') break;
          if (uc === '(') pDepth++;
          else if (uc === ')') pDepth--;
          j++;
        }
        if (pDepth === 0) {
          const label = text.slice(i + 1, closeBracket);
          const rawUrl = text.slice(closeBracket + 2, j - 1);
          flush();
          const safeHref = parseSafeHttpUrl(rawUrl);
          if (safeHref) {
            out.push(
              <a
                key={`a-${i}`}
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
              >
                {parseInline(label, depth + 1)}
              </a>
            );
          } else {
            out.push(
              <Fragment key={`bl-${i}`}>{parseInline(label, depth + 1)}</Fragment>
            );
          }
          i = j;
          continue;
        }
      }
    }

    // 3. Bold + Italic: ***...***
    if (ch === '*' && text[i + 1] === '*' && text[i + 2] === '*') {
      const nextCh = text[i + 3];
      if (nextCh && !/\s/.test(nextCh)) {
        let end = text.indexOf('***', i + 3);
        while (end !== -1 && /\s/.test(text[end - 1] || '')) {
          end = text.indexOf('***', end + 1);
        }
        if (end > i + 3) {
          flush();
          out.push(
            <strong key={`bi-${i}`}>
              <em>{parseInline(text.slice(i + 3, end), depth + 1)}</em>
            </strong>
          );
          i = end + 3;
          continue;
        }
      }
    }

    // 4. Bold: **...**
    if (ch === '*' && text[i + 1] === '*') {
      const nextCh = text[i + 2];
      if (nextCh && !/\s/.test(nextCh)) {
        let end = text.indexOf('**', i + 2);
        while (end !== -1 && /\s/.test(text[end - 1] || '')) {
          end = text.indexOf('**', end + 1);
        }
        if (end > i + 2) {
          if (
            text[end + 2] === '*' &&
            (end + 3 >= text.length || /\s|[.,!?;:)\]]/.test(text[end + 3] || ''))
          ) {
            end++;
          }
          flush();
          out.push(
            <strong key={`b-${i}`}>{parseInline(text.slice(i + 2, end), depth + 1)}</strong>
          );
          i = end + 2;
          continue;
        }
      }
    }

    // 5. Italic: *...*
    if (ch === '*' && text[i - 1] !== '*' && text[i + 1] !== '*') {
      const nextCh = text[i + 1];
      if (nextCh && !/\s/.test(nextCh)) {
        let end = i + 2;
        let found = -1;
        while (end < text.length) {
          if (
            text[end] === '*' &&
            text[end - 1] !== '*' &&
            text[end + 1] !== '*' &&
            !/\s/.test(text[end - 1] || '')
          ) {
            found = end;
            break;
          }
          end++;
        }
        if (found > i + 1) {
          flush();
          out.push(<em key={`e-${i}`}>{parseInline(text.slice(i + 1, found), depth + 1)}</em>);
          i = found + 1;
          continue;
        }
      }
    }

    buf += ch ?? '';
    i++;
  }

  flush();
  return out;
}

function CodeBlock({ code, t }: { code: string; t: I18NStrings }) {
  const [copied, setCopied] = useState(false);
  return (
    <div class="am-pre-wrap">
      <button
        type="button"
        class="am-copy-code"
        onClick={() => {
          void navigator.clipboard?.writeText(code).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
      >
        {copied ? t.copied : t.copy}
      </button>
      <pre class="am-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function SafeMarkdown({ text, t }: { text: string; t: I18NStrings }) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks: ComponentChildren[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (line.trim().startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) {
        codeLines.push(lines[i] ?? '');
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(<CodeBlock key={blocks.length} code={codeLines.join('\n')} t={t} />);
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items: ComponentChildren[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i] ?? '')) {
        const content = (lines[i] ?? '').replace(/^\s*[-*]\s+/, '');
        items.push(<li key={items.length}>{parseInline(content)}</li>);
        i++;
      }
      blocks.push(<ul key={blocks.length}>{items}</ul>);
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: ComponentChildren[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? '')) {
        const content = (lines[i] ?? '').replace(/^\s*\d+\.\s+/, '');
        items.push(<li key={items.length}>{parseInline(content)}</li>);
        i++;
      }
      blocks.push(<ol key={blocks.length}>{items}</ol>);
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i] ?? '';
      if (!cur.trim() || /^\s*[-*]\s+/.test(cur) || /^\s*\d+\.\s+/.test(cur)) break;
      paraLines.push(cur);
      i++;
    }
    blocks.push(
      <p key={blocks.length}>
        {paraLines.map((pl, idx) => (
          <Fragment key={`pl-${idx}`}>
            {idx > 0 && <br />}
            {parseInline(pl)}
          </Fragment>
        ))}
      </p>
    );
  }

  return <div class="am-md">{blocks}</div>;
}

interface SharedRuntime {
  apiBase: string;
  agentId: string;
  lang: Lang | null;
  starters: string[];
  position: 'bottom-right' | 'bottom-left';
  theme: 'light' | 'dark';
  radius: 'rounded' | 'classic' | 'sharp';
  launcherIcon: LauncherIcon;
  launcherLabel: string;
  hasExplicitPos?: boolean;
  hasExplicitTheme?: boolean;
  hasExplicitRadius?: boolean;
  hasExplicitIcon?: boolean;
  hasExplicitLabel?: boolean;
  sessionJwt?: string;
  context: Record<string, unknown>;
  setOpenExternal?: (open: boolean) => void;
}

function BookingSlotsCard({
  card,
  apiBase,
  agentId,
  conversationId,
  conversationToken,
  t,
}: {
  card: UICard;
  apiBase: string;
  agentId: string;
  conversationId?: string;
  conversationToken?: string;
  t: I18NStrings;
}) {
  const slots = (card.slots || []) as Array<{ startsAt: string; endsAt: string; label: string }>;
  const [selected, setSelected] = useState(slots[0] || null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [confirmed, setConfirmed] = useState<{ bookingId: string; icsDownloadUrl: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (confirmed) {
    const rawIcs = typeof confirmed.icsDownloadUrl === 'string' ? confirmed.icsDownloadUrl.trim() : '';
    let icsHref = '';
    if (/^https?:\/\//i.test(rawIcs)) {
      icsHref = rawIcs;
    } else if (rawIcs.startsWith('/') && !rawIcs.startsWith('//')) {
      const base = apiBase || (typeof window !== 'undefined' ? window.location.origin : '');
      icsHref = base ? `${base.replace(/\/$/, '')}${rawIcs}` : '';
    }
    return (
      <div class="am-card">
        <div class="am-card-title">{t.book} ✓</div>
        <div class="am-card-desc">{selected?.label}</div>
        {isSafeHttpUrl(icsHref) && (
          <a
            class="am-btn"
            href={icsHref.trim()}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t.downloadIcs}
          </a>
        )}
      </div>
    );
  }

  async function submitBooking(e: Event) {
    e.preventDefault();
    if (!selected || !name.trim() || !email.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`${apiBase}/api/widget/${agentId}/bookings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId,
          conversationToken,
          visitorName: name.trim(),
          visitorEmail: email.trim(),
          startsAt: selected.startsAt,
          endsAt: selected.endsAt,
          timezone: card.timezone || 'UTC',
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        throw new WidgetFriendlyError(mapStatusError(res.status, t));
      }
      if (!data?.booking?.id || !data?.icsDownloadUrl) {
        throw new WidgetFriendlyError(t.errorGeneric);
      }
      setConfirmed({ bookingId: data.booking.id, icsDownloadUrl: data.icsDownloadUrl });
    } catch (err) {
      setError(err instanceof WidgetFriendlyError ? err.message : t.errorGeneric);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form class="am-card" onSubmit={submitBooking}>
      <div class="am-card-title">{card.title}</div>
      <div class="am-slots">
        {slots.map((s) => (
          <button
            key={s.startsAt}
            type="button"
            class={`am-slot ${selected?.startsAt === s.startsAt ? 'am-slot-active' : ''}`}
            onClick={() => setSelected(s)}
          >
            {s.label}
          </button>
        ))}
      </div>
      <input
        class="am-input"
        placeholder={t.namePh}
        value={name}
        maxLength={120}
        onInput={(e) => setName((e.target as HTMLInputElement).value)}
        required
      />
      <input
        class="am-input"
        type="email"
        placeholder={t.emailPh}
        value={email}
        maxLength={255}
        onInput={(e) => setEmail((e.target as HTMLInputElement).value)}
        required
      />
      {error && <div class="am-card-desc" style={{ color: '#B91C1C' }}>{error}</div>}
      <button class="am-btn" type="submit" disabled={busy || !selected}>
        {t.book}
      </button>
    </form>
  );
}

function normalizeLauncherIcon(raw: string | null | undefined): LauncherIcon {
  if (raw === 'message' || raw === 'bot' || raw === 'headphones' || raw === 'zap') return raw;
  return 'sparkles';
}

function LauncherIconSvg({ icon, size = 22 }: { icon: LauncherIcon; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      {icon === 'message' && <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />}
      {icon === 'bot' && (
        <>
          <path d="M12 8V4H8" />
          <rect width="16" height="12" x="4" y="8" rx="2" />
          <path d="M2 14h2" />
          <path d="M20 14h2" />
          <path d="M15 13v2" />
          <path d="M9 13v2" />
        </>
      )}
      {icon === 'headphones' && (
        <path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3" />
      )}
      {icon === 'zap' && (
        <path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" />
      )}
      {icon === 'sparkles' && (
        <>
          <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
          <path d="M20 3v4" />
          <path d="M22 5h-4" />
          <path d="M4 17v2" />
          <path d="M5 18H3" />
        </>
      )}
    </svg>
  );
}

function CloseIconSvg({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

function AskminkWidgetApp({ runtime }: { runtime: SharedRuntime }) {
  const storageKey = `askmink_conv_${runtime.agentId}`;
  const [open, setOpen] = useState(false);
  const [config, setConfig] = useState<WidgetConfig | null>(null);
  const [lang, setLang] = useState<Lang>(() => resolveLanguage(runtime.lang));
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [conversationId, setConversationId] = useState<string | undefined>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
      return typeof saved?.conversationId === 'string' ? saved.conversationId : undefined;
    } catch {
      return undefined;
    }
  });
  const [conversationToken, setConversationToken] = useState<string | undefined>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
      return typeof saved?.conversationToken === 'string' ? saved.conversationToken : undefined;
    } catch {
      return undefined;
    }
  });
  const [convStatus, setConvStatus] = useState<string>('resolved_ai');
  const [rating, setRating] = useState<number | null>(null);
  const [showHandoffForm, setShowHandoffForm] = useState(false);
  const [handoffEmail, setHandoffEmail] = useState('');
  const [handoffReason, setHandoffReason] = useState('');
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [dismissedConfirmIds, setDismissedConfirmIds] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!conversationId || !conversationToken) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ conversationId, conversationToken }));
    } catch {
      // Ignore storage errors
    }
  }, [conversationId, conversationToken, storageKey]);

  useEffect(() => {
    let cancelled = false;
    runtime.setOpenExternal = setOpen;
    const initialLang = resolveLanguage(runtime.lang);

    (async () => {
      try {
        const res = await fetch(`${runtime.apiBase}/api/widget/${runtime.agentId}/config`);
        if (cancelled) return;
        const cfg = (await parseJsonSafe(res)) as WidgetConfig | null;
        if (cancelled) return;
        if (!res.ok || !cfg) {
          const errText = mapStatusError(res.status, I18N[initialLang]);
          setMessages((prev) =>
            prev.length === 0 ? [{ id: 'config-error', role: 'assistant', text: errText }] : prev
          );
          return;
        }
        const resolved = resolveLanguage(runtime.lang, cfg.defaultLanguage);
        setConfig(cfg);
        setLang(resolved);
        const welcomeText = cfg.welcomeMessage?.trim() || I18N[resolved].welcome;

        if (conversationId && conversationToken) {
          try {
            const histRes = await fetch(
              `${runtime.apiBase}/api/widget/${runtime.agentId}/conversations/${conversationId}?token=${encodeURIComponent(conversationToken)}`
            );
            if (histRes.ok) {
              const histData = await parseJsonSafe(histRes);
              if (!cancelled && Array.isArray(histData?.messages) && histData.messages.length > 0) {
                setConvStatus(histData.conversation?.status || 'resolved_ai');
                if (typeof histData.conversation?.rating === 'number') {
                  setRating(histData.conversation.rating);
                }
                const restored: ChatMsg[] = [
                  { id: 'welcome', role: 'assistant', text: welcomeText },
                  ...histData.messages
                    .filter((m: any) => m.role === 'user' || m.role === 'assistant' || m.role === 'human')
                    .map((m: any) => ({
                      id: m.id,
                      role: m.role,
                      text: m.content || '',
                      feedback: m.feedback ?? null,
                      senderName: m.senderName ?? null,
                      cards: Array.isArray(m.parts)
                        ? m.parts
                            .filter((p: any) => p?.type === 'ui_card' && p.card)
                            .map((p: any) => p.card)
                        : undefined,
                    })),
                ];
                setMessages(restored);
                return;
              }
            } else if (histRes.status === 403 || histRes.status === 404) {
              try {
                localStorage.removeItem(storageKey);
              } catch {}
              setConversationId(undefined);
              setConversationToken(undefined);
            }
          } catch {
            // Fallback to fresh welcome message
          }
        }

        setMessages((prev) =>
          prev.length === 0
            ? [{ id: 'welcome', role: 'assistant', text: welcomeText }]
            : prev.map((m) => (m.id === 'welcome' ? { ...m, text: welcomeText } : m))
        );
      } catch {
        if (cancelled) return;
        setMessages((prev) =>
          prev.length === 0
            ? [{ id: 'config-error', role: 'assistant', text: I18N[initialLang].errorGeneric }]
            : prev
        );
      }
    })();

    return () => {
      cancelled = true;
      runtime.setOpenExternal = undefined;
    };
  }, []);

  // Poll for human replies when handoff is active
  useEffect(() => {
    if (!open || !conversationId || !conversationToken) return;
    if (convStatus !== 'handoff_requested' && convStatus !== 'human_active') return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(
          `${runtime.apiBase}/api/widget/${runtime.agentId}/conversations/${conversationId}?token=${encodeURIComponent(conversationToken)}`
        );
        if (!res.ok) return;
        const data = await parseJsonSafe(res);
        if (!Array.isArray(data?.messages)) return;
        setConvStatus(data.conversation?.status || convStatus);
        const welcomeText = config?.welcomeMessage?.trim() || I18N[lang].welcome;
        setMessages([
          { id: 'welcome', role: 'assistant', text: welcomeText },
          ...data.messages
            .filter((m: any) => m.role === 'user' || m.role === 'assistant' || m.role === 'human')
            .map((m: any) => ({
              id: m.id,
              role: m.role,
              text: m.content || '',
              feedback: m.feedback ?? null,
              senderName: m.senderName ?? null,
            })),
        ]);
      } catch {
        // Ignore transient poll errors
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [open, convStatus, conversationId, conversationToken, config, lang, runtime.apiBase, runtime.agentId]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open, loading]);

  const t = I18N[lang] || I18N.en;

  const starters = Array.from(
    new Set(
      runtime.starters.length > 0
        ? runtime.starters
        : Array.isArray(config?.starterPrompts)
          ? config.starterPrompts.map((s) => String(s).trim()).filter(Boolean)
          : []
    )
  ).slice(0, 6);
  const hasUserMessage = messages.some((m) => m.role === 'user');
  const showStarters =
    !hasUserMessage &&
    !loading &&
    starters.length > 0 &&
    messages.some((m) => m.id === 'welcome');

  async function sendMessage(text: string, confirmedToolCallId?: string) {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    setLoading(true);
    if (!confirmedToolCallId) {
      setMessages((prev) => [...prev, { id: String(Date.now()), role: 'user', text: trimmed }]);
      setInput('');
    }
    try {
      const res = await fetch(`${runtime.apiBase}/api/widget/${runtime.agentId}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId,
          conversationToken,
          message: trimmed,
          pageUrl: window.location.pathname + window.location.search,
          language: lang,
          sessionJwt: runtime.sessionJwt,
          context: runtime.context,
          confirmedToolCallId,
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        throw new WidgetFriendlyError(mapStatusError(res.status, t));
      }
      if (!data) {
        throw new WidgetFriendlyError(t.errorGeneric);
      }
      if (data.conversationId) setConversationId(data.conversationId);
      if (data.conversationToken) setConversationToken(data.conversationToken);
      setMessages((prev) => [
        ...prev,
        {
          id: data.messageId || String(Date.now() + 1),
          role: 'assistant',
          text: data.text || '',
          citations: data.citations || [],
          cards: data.cards || [],
        },
      ]);
    } catch (err) {
      const friendlyText = err instanceof WidgetFriendlyError ? err.message : t.errorGeneric;
      setMessages((prev) => [
        ...prev,
        { id: String(Date.now() + 2), role: 'assistant', text: friendlyText },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function clearConversation() {
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Ignore
    }
    setConversationId(undefined);
    setConversationToken(undefined);
    setConvStatus('resolved_ai');
    setRating(null);
    setShowHandoffForm(false);
    const welcomeText = config?.welcomeMessage?.trim() || I18N[lang].welcome;
    setMessages([{ id: 'welcome', role: 'assistant', text: welcomeText }]);
  }

  async function sendFeedback(messageId: string | undefined, feedback?: 'up' | 'down', stars?: number) {
    if (!conversationId || !conversationToken) return;
    if (messageId && feedback) {
      setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, feedback } : m)));
    }
    if (stars !== undefined) {
      setRating(stars);
    }
    try {
      await fetch(`${runtime.apiBase}/api/widget/${runtime.agentId}/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId,
          conversationToken,
          messageId: messageId && UUID_RE.test(messageId) ? messageId : undefined,
          feedback,
          rating: stars,
        }),
      });
    } catch {
      // Ignore network errors
    }
  }

  async function submitHandoff(e: Event) {
    e.preventDefault();
    if (!conversationId || !conversationToken || handoffBusy) return;
    setHandoffBusy(true);
    try {
      const res = await fetch(`${runtime.apiBase}/api/widget/${runtime.agentId}/handoff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId,
          conversationToken,
          visitorEmail: handoffEmail.trim() || undefined,
          reason: handoffReason.trim() || undefined,
        }),
      });
      if (res.ok) {
        setConvStatus('handoff_requested');
        setShowHandoffForm(false);
        setHandoffReason('');
        setMessages((prev) => [
          ...prev,
          { id: String(Date.now()), role: 'assistant', text: t.humanRequested },
        ]);
      }
    } finally {
      setHandoffBusy(false);
    }
  }

  const safePrimaryColor = HEX_COLOR_RE.test(config?.primaryColor || '')
    ? config!.primaryColor
    : '#2563EB';

  const effectivePosition = runtime.hasExplicitPos
    ? runtime.position
    : config?.widgetConfig?.position || runtime.position;
  const effectiveTheme = runtime.hasExplicitTheme
    ? runtime.theme
    : config?.widgetConfig?.theme || runtime.theme;
  const effectiveRadius = runtime.hasExplicitRadius
    ? runtime.radius
    : config?.widgetConfig?.cornerStyle || runtime.radius;
  const effectiveLauncherIcon: LauncherIcon = runtime.hasExplicitIcon
    ? runtime.launcherIcon
    : normalizeLauncherIcon(config?.widgetConfig?.launcherIcon || runtime.launcherIcon);
  const effectiveLauncherLabel = runtime.hasExplicitLabel
    ? runtime.launcherLabel
    : config?.widgetConfig?.launcherStyle === 'pill'
      ? config.widgetConfig.launcherLabel || ''
      : config?.widgetConfig?.launcherStyle === 'icon'
        ? ''
        : runtime.launcherLabel;

  const renderedMessages = useMemo(
    () =>
      messages.map((m) => (
        <div
          key={m.id}
          class={`am-msg ${
            m.role === 'user' ? 'am-msg-user' : m.role === 'human' ? 'am-msg-human' : 'am-msg-bot'
          }`}
        >
          {m.role === 'human' && (
            <div class="am-human-tag">{m.senderName || t.humanAgent}</div>
          )}
          {m.role === 'assistant' || m.role === 'human' ? (
            <SafeMarkdown text={m.text} t={t} />
          ) : (
            <div class="am-user-text">{m.text}</div>
          )}

          {m.citations && m.citations.length > 0 && (
            <div class="am-citations">
              {m.citations.map((c, idx) =>
                isSafeHttpUrl(c.url) ? (
                  <a
                    key={c.sourceId || idx}
                    class="am-cite"
                    href={c.url.trim()}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {c.title}
                  </a>
                ) : (
                  <span key={c.sourceId || idx} class="am-cite">
                    {c.title}
                  </span>
                )
              )}
            </div>
          )}

          {dedupeCards(m.cards).map((card, idx) => {
            if (card.type === 'booking_slots') {
              return (
                <BookingSlotsCard
                  key={idx}
                  card={card}
                  apiBase={runtime.apiBase}
                  agentId={runtime.agentId}
                  conversationId={conversationId}
                  conversationToken={conversationToken}
                  t={t}
                />
              );
            }
            if (card.type === 'product_card') {
              const pid = typeof card.productId === 'string' ? card.productId.trim() : '';
              return (
                <div key={pid ? `product-${pid}` : idx} class="am-card">
                  <div class="am-card-title">{card.name}</div>
                  <div class="am-card-desc">{card.description}</div>
                  <div class="am-price">{card.priceLabel}</div>
                  {isSafeHttpUrl(card.checkoutUrl) && (
                    <a
                      class="am-btn"
                      href={card.checkoutUrl.trim()}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {t.checkout}
                    </a>
                  )}
                </div>
              );
            }
            if (card.type === 'ticket_card') {
              return (
                <div key={idx} class="am-card">
                  <div class="am-card-title">{card.subject}</div>
                  <div class="am-card-desc">{card.summary}</div>
                  <span class="am-badge am-badge-ok">{card.status}</span>
                </div>
              );
            }
            if (card.type === 'diagnostic_card') {
              const cls =
                card.status === 'success'
                  ? 'am-badge-ok'
                  : card.status === 'warning'
                    ? 'am-badge-warn'
                    : 'am-badge-err';
              return (
                <div key={idx} class="am-card">
                  <div class="am-card-title">{card.toolName}</div>
                  <div class="am-card-desc">{card.summary}</div>
                  <span class={`am-badge ${cls}`}>{card.status}</span>
                </div>
              );
            }
            if (card.type === 'confirmation_request') {
              const callId = String(card.toolCallId || idx);
              const dismissed = Boolean(dismissedConfirmIds[callId]);
              return (
                <div key={idx} class="am-card">
                  <div class="am-card-title">{card.toolName}</div>
                  <div class="am-card-desc">{card.description}</div>
                  {!dismissed && (
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        class="am-btn"
                        disabled={loading}
                        onClick={() => {
                          setDismissedConfirmIds((prev) => ({ ...prev, [callId]: true }));
                          void sendMessage(`Confirm ${card.toolName}`, card.toolCallId);
                        }}
                      >
                        {t.confirmAction}
                      </button>
                      <button
                        type="button"
                        class="am-btn am-btn-sec"
                        disabled={loading}
                        onClick={() =>
                          setDismissedConfirmIds((prev) => ({ ...prev, [callId]: true }))
                        }
                      >
                        {t.cancel}
                      </button>
                    </div>
                  )}
                </div>
              );
            }
            if (card.type === 'rating_request') {
              return (
                <div key={idx} class="am-card am-rating-card">
                  <div class="am-card-title">
                    {rating ? t.thanksRating : (card.title || t.rateConversation)}
                  </div>
                  {card.subtitle && !rating && (
                    <div class="am-card-desc">{card.subtitle}</div>
                  )}
                  <div class="am-stars" role="group" aria-label={t.rateConversation}>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        class={`am-star ${(rating ?? 0) >= star ? 'am-star-active' : ''}`}
                        aria-label={`${star} star`}
                        aria-pressed={rating === star}
                        onClick={() => void sendFeedback(undefined, undefined, star)}
                      >
                        ★
                      </button>
                    ))}
                  </div>
                </div>
              );
            }
            return null;
          })}
        </div>
      )),
    [
      messages,
      loading,
      dismissedConfirmIds,
      rating,
      t,
      runtime.apiBase,
      runtime.agentId,
      conversationId,
      conversationToken,
    ]
  );

  return (
    <div
      class="am-root"
      data-position={effectivePosition}
      data-theme={effectiveTheme}
      data-radius={effectiveRadius}
      style={{ '--am-primary': safePrimaryColor } as any}
    >
      {open && (
        <div class="am-panel" role="dialog" aria-label={config?.name || t.chatDialogLabel}>
          <div class="am-header">
            <div class="am-brand">
              <div class="am-avatar">{(config?.name || 'A').slice(0, 1).toUpperCase()}</div>
              <div>
                <h2 class="am-title">{config?.name || 'Askmink'}</h2>
                <div class="am-status">
                  <span class="am-dot" />
                  <span>{t.online}</span>
                </div>
              </div>
            </div>
            <div class="am-header-actions">
              {conversationId && conversationToken && convStatus !== 'handoff_requested' && convStatus !== 'human_active' && (
                <button
                  type="button"
                  class="am-icon-btn"
                  title={t.talkHuman}
                  onClick={() => setShowHandoffForm((v) => !v)}
                >
                  {t.talkHuman}
                </button>
              )}
              {hasUserMessage && (
                <button
                  type="button"
                  class="am-icon-btn"
                  title={t.clearChat}
                  onClick={clearConversation}
                >
                  {t.clearChat}
                </button>
              )}
              <button
                type="button"
                class="am-close"
                aria-label={t.close}
                onClick={() => setOpen(false)}
              >
                ×
              </button>
            </div>
          </div>

          <div class="am-messages" ref={scrollRef}>
            {renderedMessages}

            {showStarters && (
              <div class="am-starters">
                {starters.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    class="am-starter"
                    onClick={() => sendMessage(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}

            {loading && (
              <div class="am-msg am-msg-bot am-thinking" aria-live="polite">
                <span class="am-dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
                <span>{t.thinking}</span>
              </div>
            )}
          </div>

          {showHandoffForm && (
            <form class="am-handoff-box" onSubmit={submitHandoff}>
              <input
                class="am-input"
                type="email"
                placeholder={t.emailPh}
                value={handoffEmail}
                onInput={(e) => setHandoffEmail((e.target as HTMLInputElement).value)}
              />
              <input
                class="am-input"
                placeholder={t.handoffReasonPh}
                value={handoffReason}
                onInput={(e) => setHandoffReason((e.target as HTMLInputElement).value)}
              />
              <div style={{ display: 'flex', gap: '6px' }}>
                <button class="am-btn" type="submit" disabled={handoffBusy}>
                  {t.handoffSubmit}
                </button>
                <button
                  class="am-btn am-btn-sec"
                  type="button"
                  onClick={() => setShowHandoffForm(false)}
                >
                  {t.cancel}
                </button>
              </div>
            </form>
          )}

          <form
            class="am-form"
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
          >
            <input
              class="am-composer"
              placeholder={t.placeholder}
              aria-label={t.placeholder}
              value={input}
              maxLength={4000}
              onInput={(e) => setInput((e.target as HTMLInputElement).value)}
              disabled={loading}
            />
            <button class="am-btn" type="submit" disabled={loading}>
              {t.send}
            </button>
          </form>

          {config?.showBranding !== false && (
            <div class="am-footer">
              <a
                class="am-footer-link"
                href="https://askmink.synapside.com/"
                target="_blank"
                rel="noopener noreferrer"
              >
                {t.powered.includes('Askmink') ? (
                  <>
                    {t.powered.split('Askmink')[0]}
                    <strong class="am-footer-brand">Askmink</strong>
                    {t.powered.split('Askmink').slice(1).join('Askmink')}
                  </>
                ) : (
                  t.powered
                )}
              </a>
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        class={`am-launcher ${!effectiveLauncherLabel || open ? 'am-launcher-icon' : ''}`}
        aria-label={open ? t.closeLauncher : effectiveLauncherLabel || t.openLauncher}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? (
          <CloseIconSvg size={20} />
        ) : effectiveLauncherLabel ? (
          <>
            <LauncherIconSvg icon={effectiveLauncherIcon} size={16} />
            <span>{effectiveLauncherLabel}</span>
          </>
        ) : (
          <LauncherIconSvg icon={effectiveLauncherIcon} size={22} />
        )}
      </button>
    </div>
  );
}

function parseStarters(raw: string | null): string[] {
  const trimmed = (raw || '').trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const items = parsed.map((x) => String(x).trim()).filter(Boolean);
        return Array.from(new Set(items)).slice(0, 6);
      }
    } catch {
      // Fallback to delimiter parsing below
    }
  }
  const sep = trimmed.includes(';;') ? ';;' : '|';
  const items = trimmed
    .split(sep)
    .map((s) => s.trim())
    .filter(Boolean);
  return Array.from(new Set(items)).slice(0, 6);
}

let activeRuntime: SharedRuntime | null = null;
let activeMountEl: HTMLElement | null = null;

function registerGlobalApi() {
  const api = Object.freeze({
    identify(signedJwt: string) {
      if (activeRuntime && typeof signedJwt === 'string' && signedJwt.trim().length > 0 && signedJwt.length <= 4096) {
        activeRuntime.sessionJwt = signedJwt.trim();
      }
    },
    setContext(ctx: Record<string, unknown>) {
      if (activeRuntime && ctx && typeof ctx === 'object' && !Array.isArray(ctx)) {
        activeRuntime.context = { ...activeRuntime.context, ...ctx };
      }
    },
    open() {
      activeRuntime?.setOpenExternal?.(true);
    },
    close() {
      activeRuntime?.setOpenExternal?.(false);
    },
  });

  if (!Object.prototype.hasOwnProperty.call(window, 'Askmink')) {
    try {
      Object.defineProperty(window, 'Askmink', {
        value: api,
        writable: false,
        configurable: false,
        enumerable: true,
      });
    } catch {
      (window as any).Askmink = api;
    }
  }
}

function bootWidget() {
  let scriptEl = document.currentScript as HTMLScriptElement | null;
  if (!scriptEl) {
    const scripts = document.querySelectorAll<HTMLScriptElement>('script[data-agent]');
    scriptEl = scripts[scripts.length - 1] || null;
  }
  if (!scriptEl || !document.body) return;

  const rawAgentId = (scriptEl.getAttribute('data-agent') || '').trim();
  if (!UUID_RE.test(rawAgentId)) return;

  const scriptSrc = scriptEl.getAttribute('src') || '';
  let apiBase = (scriptEl.getAttribute('data-api') || '').trim();
  if (!apiBase && scriptSrc) {
    try {
      apiBase = new URL(scriptSrc, window.location.href).origin;
    } catch {
      apiBase = window.location.origin;
    }
  }
  if (!apiBase) apiBase = window.location.origin;
  const safeApiOrigin = parseSafeHttpUrl(apiBase);
  if (!safeApiOrigin) return;
  const normalizedApiBase = new URL(safeApiOrigin).origin;

  const rawPos = scriptEl.getAttribute('data-position');
  const rawTheme = scriptEl.getAttribute('data-theme');
  const rawRadius = scriptEl.getAttribute('data-radius');
  const rawIcon = scriptEl.getAttribute('data-launcher-icon');
  const rawLabel = (scriptEl.getAttribute('data-launcher-label') || '').trim().slice(0, 40);

  const runtime: SharedRuntime = {
    apiBase: normalizedApiBase,
    agentId: rawAgentId,
    lang: normalizeLang(scriptEl.getAttribute('data-lang')),
    starters: parseStarters(scriptEl.getAttribute('data-starters')),
    position: rawPos === 'bottom-left' ? 'bottom-left' : 'bottom-right',
    theme: rawTheme === 'dark' ? 'dark' : 'light',
    radius: rawRadius === 'classic' || rawRadius === 'sharp' ? rawRadius : 'rounded',
    launcherIcon: normalizeLauncherIcon(rawIcon),
    launcherLabel: rawLabel,
    hasExplicitPos: Boolean(rawPos),
    hasExplicitTheme: Boolean(rawTheme),
    hasExplicitRadius: Boolean(rawRadius),
    hasExplicitIcon: Boolean(rawIcon),
    hasExplicitLabel: scriptEl.hasAttribute('data-launcher-label'),
    context: {},
  };

  activeRuntime = runtime;
  registerGlobalApi();

  if (activeMountEl) {
    render(null, activeMountEl);
    activeMountEl = null;
  }
  document.querySelectorAll('#askmink-widget-host').forEach((existing) => existing.remove());

  const host = document.createElement('div');
  host.id = 'askmink-widget-host';
  document.body.appendChild(host);

  // Closed Shadow DOM isolates widget DOM/chat messages from third-party scripts on the host page
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = WIDGET_CSS;
  shadow.appendChild(style);

  const mount = document.createElement('div');
  mount.setAttribute('data-am-mount', '1');
  shadow.appendChild(mount);
  activeMountEl = mount;
  render(<AskminkWidgetApp runtime={runtime} />, mount);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootWidget);
} else {
  bootWidget();
}
