import {
  Tracer,
  Span,
  SpanKind,
  SpanStatusCode,
  generateTraceId,
  generateSpanId,
  type SpanData,
} from '../src/index';

describe('helpers', () => {
  it('generateTraceId returns 32 hex chars', () => {
    const id = generateTraceId();
    expect(id).toHaveLength(32);
    expect(id).toMatch(/^[0-9a-f]{32}$/);
  });

  it('generateSpanId returns 16 hex chars', () => {
    const id = generateSpanId();
    expect(id).toHaveLength(16);
    expect(id).toMatch(/^[0-9a-f]{16}$/);
  });

  it('generates unique IDs', () => {
    expect(generateTraceId()).not.toBe(generateTraceId());
    expect(generateSpanId()).not.toBe(generateSpanId());
  });
});

describe('Span', () => {
  it('creates a root span with defaults', () => {
    const span = new Span({ name: 'test' });
    expect(span.name).toBe('test');
    expect(span.kind).toBe(SpanKind.INTERNAL);
    expect(span.parentSpanId).toBeNull();
    expect(span.isEnded).toBe(false);
    expect(span.durationMs).toBeNull();
  });

  it('creates a child span linked to parent', () => {
    const parent = new Span({ name: 'parent' });
    const child = new Span({ name: 'child', parent });
    expect(child.parentSpanId).toBe(parent.spanId);
    expect(child.traceId).toBe(parent.traceId);
  });

  it('end() sets endTime and durationMs', () => {
    const span = new Span({ name: 'test', startTime: 1000 });
    span.end(1050);
    expect(span.isEnded).toBe(true);
    expect(span.durationMs).toBe(50);
  });

  it('end() is idempotent', () => {
    const span = new Span({ name: 'test', startTime: 1000 });
    span.end(1050);
    span.end(2000); // should be ignored
    expect(span.durationMs).toBe(50);
  });

  it('setAttribute / setAttributes work and chain', () => {
    const span = new Span({ name: 'test' })
      .setAttribute('a', 1)
      .setAttributes({ b: true, c: 'hello' });
    const json = span.toJSON();
    expect(json.attributes).toEqual({ a: 1, b: true, c: 'hello' });
  });

  it('addEvent records events', () => {
    const span = new Span({ name: 'test' });
    span.addEvent('cache.miss', { key: 'user:42' }, 1234);
    span.addEvent('cache.hit', { key: 'user:43' });
    expect(span.toJSON().events).toHaveLength(2);
    expect(span.toJSON().events[0].name).toBe('cache.miss');
    expect(span.toJSON().events[0].timestamp).toBe(1234);
  });

  it('ok() / error() set status', () => {
    const span = new Span({ name: 'test' });
    expect(span.toJSON().status.code).toBe(SpanStatusCode.UNSET);

    span.ok();
    expect(span.toJSON().status.code).toBe(SpanStatusCode.OK);

    span.error('something broke');
    const s = span.toJSON().status;
    expect(s.code).toBe(SpanStatusCode.ERROR);
    expect(s.message).toBe('something broke');
  });

  it('toJSON produces a complete snapshot', () => {
    const span = new Span(
      { name: 'http.request', kind: SpanKind.SERVER, attributes: { method: 'GET' } },
      { service: 'api' },
    );
    span.addLink({ traceId: generateTraceId(), spanId: generateSpanId() });
    span.end();

    const json: SpanData = span.toJSON();
    expect(json.traceId).toHaveLength(32);
    expect(json.spanId).toHaveLength(16);
    expect(json.name).toBe('http.request');
    expect(json.kind).toBe(SpanKind.SERVER);
    expect(json.attributes).toEqual({ method: 'GET' });
    expect(json.links).toHaveLength(1);
    expect(json.resource).toEqual({ service: 'api' });
    expect(json.endTime).not.toBeNull();
    expect(json.durationMs).not.toBeNull();
  });
});

describe('Tracer', () => {
  it('startSpan creates spans with resource', () => {
    const tracer = new Tracer({ service: 'test', version: '1.0.0' });
    const span = tracer.startSpan({ name: 'work' });
    expect(span.toJSON().resource).toEqual({ service: 'test', version: '1.0.0' });
  });

  it('flush sends ended spans to exporters', () => {
    const collected: SpanData[][] = [];
    const tracer = new Tracer().addExporter((spans) => collected.push(spans));

    const s1 = tracer.startSpan({ name: 'a' });
    const s2 = tracer.startSpan({ name: 'b' });
    s1.end();
    s2.end();

    const count = tracer.flush();
    expect(count).toBe(2);
    expect(collected).toHaveLength(1);
    expect(collected[0]).toHaveLength(2);
    expect(collected[0].map((s) => s.name).sort()).toEqual(['a', 'b']);
  });

  it('flush only sends ended spans', () => {
    const collected: SpanData[][] = [];
    const tracer = new Tracer().addExporter((spans) => collected.push(spans));

    tracer.startSpan({ name: 'ended' }).end();
    tracer.startSpan({ name: 'active' }); // not ended

    expect(tracer.flush()).toBe(1);
    expect(collected[0][0].name).toBe('ended');
    expect(tracer.activeCount).toBe(1);
  });

  it('activeCount / totalPending track correctly', () => {
    const tracer = new Tracer();
    expect(tracer.activeCount).toBe(0);
    expect(tracer.totalPending).toBe(0);

    const s = tracer.startSpan({ name: 'a' });
    expect(tracer.activeCount).toBe(1);
    expect(tracer.totalPending).toBe(1);

    s.end();
    expect(tracer.activeCount).toBe(0);
    expect(tracer.totalPending).toBe(1); // not yet flushed

    tracer.flush();
    expect(tracer.totalPending).toBe(0);
  });

  it('withSpan auto-ends and marks OK on success', async () => {
    const collected: SpanData[][] = [];
    const tracer = new Tracer().setFlushOnEnd(true).addExporter((spans) => collected.push(spans));

    const result = await tracer.withSpan({ name: 'task' }, async (span) => {
      span.setAttribute('work', 42);
      return 'done';
    });

    expect(result).toBe('done');
    const span = collected[0][0];
    expect(span.status.code).toBe(SpanStatusCode.OK);
    expect(span.attributes.work).toBe(42);
    expect(span.endTime).not.toBeNull();
  });

  it('withSpan auto-ends and marks ERROR on throw', async () => {
    const collected: SpanData[][] = [];
    const tracer = new Tracer().setFlushOnEnd(true).addExporter((spans) => collected.push(spans));

    await expect(
      tracer.withSpan({ name: 'fail' }, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    const span = collected[0][0];
    expect(span.status.code).toBe(SpanStatusCode.ERROR);
    expect(span.status.message).toBe('boom');
    expect(span.endTime).not.toBeNull();
  });

  it('flushOnEnd triggers flush after every span end', () => {
    const collected: SpanData[][] = [];
    const tracer = new Tracer().addExporter((spans) => collected.push(spans));
    tracer.setFlushOnEnd(true);

    tracer.startSpan({ name: 'a' }).end();
    expect(collected).toHaveLength(1);

    tracer.startSpan({ name: 'b' }).end();
    expect(collected).toHaveLength(2);
  });
});
