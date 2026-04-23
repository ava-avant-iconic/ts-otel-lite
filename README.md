# ts-otel-lite

Lightweight OpenTelemetry-compatible span builder with **zero runtime dependencies**.

Create, nest, annotate, and export trace spans without pulling in the full OTel SDK — ideal for serverless functions, edge runtimes (Cloudflare Workers, Vercel Edge), and anywhere bundle size matters.

## Install

```bash
npm install ts-otel-lite
```

## Quick Start

```typescript
import { Tracer, SpanKind } from 'ts-otel-lite';

const tracer = new Tracer({ service: 'my-api', version: '1.0.0' })
  .addExporter((spans) => console.log(JSON.stringify(spans, null, 2)));

// Manual span control
const root = tracer.startSpan({ name: 'handleRequest', kind: SpanKind.SERVER });
root.setAttribute('http.method', 'GET');
root.addEvent('cache.miss', { key: 'user:42' });

const child = tracer.startSpan({ name: 'db.query', parent: root });
child.setAttribute('db.statement', 'SELECT * FROM users');
child.end();

root.ok();
root.end();

tracer.flush(); // → exporters receive all ended spans as OTel-compatible JSON
```

## Async Helper

```typescript
const result = await tracer.withSpan(
  { name: 'fetchData', kind: SpanKind.CLIENT },
  async (span) => {
    span.setAttribute('url', 'https://api.example.com/data');
    const data = await fetch('https://api.example.com/data');
    span.setAttribute('status', data.status);
    return data.json();
  },
);
// Span is automatically ended and marked OK (or ERROR if it threw)
```

## API

| Export | Description |
|--------|-------------|
| `Tracer` | Main entry — creates spans, manages exporters |
| `Span` | A single trace span (nestable, chainable) |
| `SpanKind` | INTERNAL, SERVER, CLIENT, PRODUCER, CONSUMER |
| `SpanStatusCode` | UNSET, OK, ERROR |
| `generateTraceId()` | Random 32-char hex trace ID |
| `generateSpanId()` | Random 16-char hex span ID |

## Features

- 🪶 Zero runtime dependencies
- 🔗 Nested spans with automatic trace propagation
- 📝 Attributes, events, links, status
- 🚀 `withSpan()` async helper with auto error-capture
- 📦 OTel-compatible JSON output — works with any collector
- 🧪 Full TypeScript strict mode

## License

MIT © AVANT-ICONIC
