// ts-otel-lite: Lightweight OpenTelemetry-compatible span builder
// Zero dependencies — ideal for serverless & edge runtimes

// ── Types ───────────────────────────────────────────────────────────

/** Span status codes, mirroring OpenTelemetry StatusCode. */
export enum SpanStatusCode {
  UNSET = 'UNSET',
  OK = 'OK',
  ERROR = 'ERROR',
}

/** A single attribute key-value pair. */
export interface SpanAttribute {
  key: string;
  value: string | number | boolean;
}

/** An event recorded during a span's lifetime. */
export interface SpanEvent {
  name: string;
  timestamp: number;
  attributes: Record<string, string | number | boolean>;
}

/** A link to another span. */
export interface SpanLink {
  traceId: string;
  spanId: string;
  attributes?: Record<string, string | number | boolean>;
}

/** Options when starting a new span. */
export interface SpanOptions {
  /** Span name (e.g. "http.request", "db.query"). */
  name: string;
  /** Kind of span. */
  kind?: SpanKind;
  /** Start time as epoch milliseconds (defaults to Date.now()). */
  startTime?: number;
  /** Parent span — pass a Span instance to nest. */
  parent?: Span;
  /** Links to other spans. */
  links?: SpanLink[];
  /** Initial attributes. */
  attributes?: Record<string, string | number | boolean>;
}

/** Span kinds, mirroring OpenTelemetry SpanKind. */
export enum SpanKind {
  INTERNAL = 0,
  SERVER = 1,
  CLIENT = 2,
  PRODUCER = 3,
  CONSUMER = 4,
}

/** The serialisable JSON representation of a completed span. */
export interface SpanData {
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  name: string;
  kind: SpanKind;
  startTime: number;
  endTime: number | null;
  durationMs: number | null;
  status: { code: SpanStatusCode; message?: string };
  attributes: Record<string, string | number | boolean>;
  events: SpanEvent[];
  links: SpanLink[];
  resource: Record<string, string | number | boolean>;
}

/** Function signature for an exporter. */
export type SpanExporter = (spans: SpanData[]) => void;

// ── Helpers ─────────────────────────────────────────────────────────

/** Generate a random hex string of the given byte length. */
function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  // Use crypto if available (Node 18+, browsers, edge runtimes)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    // Fallback for very old runtimes
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Generate a 32-char trace ID (16 bytes hex). */
export function generateTraceId(): string {
  return randomHex(16);
}

/** Generate a 16-char span ID (8 bytes hex). */
export function generateSpanId(): string {
  return randomHex(8);
}

/** Return current epoch-millis timestamp. */
export function nowMs(): number {
  return Date.now();
}

// ── Span ────────────────────────────────────────────────────────────

/**
 * Represents a single span in a trace.
 *
 * Spans can be nested by passing a parent span via `SpanOptions.parent`.
 * A span is mutable until `end()` is called.
 */
export class Span {
  public readonly traceId: string;
  public readonly spanId: string;
  public readonly parentSpanId: string | null;
  public readonly name: string;
  public readonly kind: SpanKind;
  public readonly startTime: number;

  private _endTime: number | null = null;
  private _status: { code: SpanStatusCode; message?: string } = {
    code: SpanStatusCode.UNSET,
  };
  private readonly _attributes: Record<string, string | number | boolean> = {};
  private readonly _events: SpanEvent[] = [];
  private readonly _links: SpanLink[];
  private readonly _resource: Record<string, string | number | boolean>;

  constructor(
    opts: SpanOptions,
    resource: Record<string, string | number | boolean> = {},
  ) {
    this.traceId = opts.parent?.traceId ?? generateTraceId();
    this.spanId = generateSpanId();
    this.parentSpanId = opts.parent?.spanId ?? null;
    this.name = opts.name;
    this.kind = opts.kind ?? SpanKind.INTERNAL;
    this.startTime = opts.startTime ?? nowMs();
    this._links = opts.links ? [...opts.links] : [];
    this._resource = { ...resource };

    if (opts.attributes) {
      Object.assign(this._attributes, opts.attributes);
    }
  }

  // ── Mutation ─────────────────────────────────────────────────────

  /** Set a single attribute. Returns `this` for chaining. */
  setAttribute(key: string, value: string | number | boolean): this {
    this._attributes[key] = value;
    return this;
  }

  /** Set multiple attributes at once. Returns `this` for chaining. */
  setAttributes(attrs: Record<string, string | number | boolean>): this {
    Object.assign(this._attributes, attrs);
    return this;
  }

  /** Record an event. Returns `this` for chaining. */
  addEvent(
    name: string,
    attributes: Record<string, string | number | boolean> = {},
    timestamp?: number,
  ): this {
    this._events.push({
      name,
      timestamp: timestamp ?? nowMs(),
      attributes,
    });
    return this;
  }

  /** Add a link to another span. Returns `this` for chaining. */
  addLink(link: SpanLink): this {
    this._links.push(link);
    return this;
  }

  /** Mark the span as OK. */
  ok(message?: string): this {
    this._status = { code: SpanStatusCode.OK, message };
    return this;
  }

  /** Mark the span as ERROR. */
  error(message?: string): this {
    this._status = { code: SpanStatusCode.ERROR, message };
    return this;
  }

  private _onEnd?: () => void;

  /** End the span. Accepts an optional explicit end-time. Returns `this`. */
  end(endTime?: number): this {
    if (this._endTime === null) {
      this._endTime = endTime ?? nowMs();
      this._onEnd?.();
    }
    return this;
  }

  // ── Query ────────────────────────────────────────────────────────

  /** Whether the span has been ended. */
  get isEnded(): boolean {
    return this._endTime !== null;
  }

  /** Duration in milliseconds (null if span hasn't ended). */
  get durationMs(): number | null {
    return this._endTime !== null ? this._endTime - this.startTime : null;
  }

  // ── Serialisation ────────────────────────────────────────────────

  /** Convert to a plain JSON-safe object. */
  toJSON(): SpanData {
    return {
      traceId: this.traceId,
      spanId: this.spanId,
      parentSpanId: this.parentSpanId,
      name: this.name,
      kind: this.kind,
      startTime: this.startTime,
      endTime: this._endTime,
      durationMs: this.durationMs,
      status: { ...this._status },
      attributes: { ...this._attributes },
      events: this._events.map((e) => ({ ...e, attributes: { ...e.attributes } })),
      links: this._links.map((l) => ({ ...l })),
      resource: { ...this._resource },
    };
  }
}

// ── Tracer ──────────────────────────────────────────────────────────

/**
 * Main entry point: a Tracer that creates spans and flushes them to
 * registered exporters.
 *
 * @example
 * ```ts
 * const tracer = new Tracer({ name: 'my-service', version: '1.0.0' })
 *   .addExporter((spans) => console.log(JSON.stringify(spans)));
 *
 * const root = tracer.startSpan({ name: 'handleRequest', kind: SpanKind.SERVER });
 * // ... do work ...
 * root.end();
 *
 * tracer.flush(); // calls exporters with all ended spans
 * ```
 */
export class Tracer {
  public readonly resource: Record<string, string | number | boolean>;
  private readonly _spans: Span[] = [];
  private readonly _exporters: SpanExporter[] = [];
  private _flushOnEnd: boolean;

  constructor(
    resource: Record<string, string | number | boolean> = {},
    options: { flushOnEnd?: boolean } = {},
  ) {
    this.resource = { ...resource };
    this._flushOnEnd = options.flushOnEnd ?? false;
  }

  // ── Configuration ────────────────────────────────────────────────

  /** Register an exporter. Returns `this` for chaining. */
  addExporter(exporter: SpanExporter): this {
    this._exporters.push(exporter);
    return this;
  }

  /** Set whether flush is automatically called when a span ends. */
  setFlushOnEnd(enabled: boolean): this {
    this._flushOnEnd = enabled;
    return this;
  }

  // ── Span creation ────────────────────────────────────────────────

  /** Start a new span. */
  startSpan(opts: SpanOptions): Span {
    const span = new Span(opts, this.resource);
    if (this._flushOnEnd) {
      (span as any)._onEnd = () => this.flush();
    }
    this._spans.push(span);
    return span;
  }

  /**
   * Convenience: start a span, run the callback, end the span.
   * Automatically marks the span as OK or ERROR based on callback result.
   */
  async withSpan<T>(opts: SpanOptions, fn: (span: Span) => Promise<T>): Promise<T> {
    const span = this.startSpan(opts);
    try {
      const result = await fn(span);
      span.ok();
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      span.error(message);
      throw err;
    } finally {
      span.end();
      if (this._flushOnEnd) {
        this.flush();
      }
    }
  }

  // ── Export ───────────────────────────────────────────────────────

  /**
   * Flush all ended spans to registered exporters, then remove them.
   * Returns the number of spans flushed.
   */
  flush(): number {
    const ended = this._spans.filter((s) => s.isEnded);
    if (ended.length === 0) return 0;

    const data = ended.map((s) => s.toJSON());
    for (const exporter of this._exporters) {
      exporter(data);
    }

    // Remove ended spans
    for (let i = this._spans.length - 1; i >= 0; i--) {
      if (this._spans[i].isEnded) {
        this._spans.splice(i, 1);
      }
    }

    return data.length;
  }

  /** Number of active (non-ended) spans. */
  get activeCount(): number {
    return this._spans.filter((s) => !s.isEnded).length;
  }

  /** Total number of spans (active + ended but not yet flushed). */
  get totalPending(): number {
    return this._spans.length;
  }
}
