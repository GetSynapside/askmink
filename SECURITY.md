# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in Askmink, please report it responsibly:

- **Do not** open a public GitHub issue with exploit details.
- Email **security@synapside.com** with a clear description, reproduction steps, and potential impact.
- We will acknowledge receipt within 48 hours and coordinate a fix before public disclosure.

## Security Architecture Highlights

- BYOK API keys encrypted at rest with AES-256-GCM.
- SSRF protection on all outbound HTTP tool calls, MCP servers, webhooks, and URL crawlers.
- Immutable `{{session.*}}` JWT claims for authenticated widget sessions.
- Strict CSRF + Origin allowlist + rate limiting on public endpoints.
