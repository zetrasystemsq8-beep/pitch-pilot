import { sleep as realSleep, clamp, cleanText } from './util.js';

export class HttpError extends Error {
  constructor(message, { status = null, kind = 'network' } = {}) {
    super(message);
    this.status = status;
    this.kind = kind;
  }
}

const MAX_BYTES = 8 * 1024 * 1024;

/**
 * Small JSON client: timeouts, exponential backoff, Retry-After, per-source
 * rate limiting, per-run request budgets and an overall run deadline.
 */
export function createHttpClient(config, deps = {}) {
  const fetchFn = deps.fetch ?? globalThis.fetch;
  const sleep = deps.sleep ?? realSleep;
  const clock = deps.clock ?? Date.now;
  const { timeoutMs, maxRetries, backoffBaseMs, maxBackoffMs, runDeadlineMs } = config.http;
  const started = clock();
  const state = {};
  const stats = {};

  async function request(sourceName, path, parse) {
    const source = config.sources[sourceName];
    if (!source) throw new HttpError(`Unknown source ${sourceName}`, { kind: 'config' });
    const s = (state[sourceName] ??= { times: [], used: 0, blocked: false });
    const stat = (stats[sourceName] ??= { requests: 0, ok: 0, failed: 0 });
    const url = `${source.baseUrl}${path}`;
    let lastError;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      if (s.blocked) throw lastError ?? new HttpError(`${sourceName}: rate limited, skipped for this run`, { status: 429, kind: 'rate-limit' });
      if (s.used >= source.maxRequestsPerRun) {
        throw lastError ?? new HttpError(`${sourceName}: per-run request budget used up`, { kind: 'budget' });
      }
      // Sliding one-minute window.
      s.times = s.times.filter((t) => clock() - t < 60000);
      const windowWait = s.times.length >= source.requestsPerMinute ? s.times[0] + 60000 - clock() : 0;
      // Optional pause between two calls to the same service, so bursts do not trip its rate limit.
      const gapWait = source.minGapMs && s.times.length ? Math.max(0, s.times.at(-1) + source.minGapMs - clock()) : 0;
      const wait = Math.max(windowWait, gapWait);
      if (clock() - started + wait + timeoutMs > runDeadlineMs) {
        throw lastError ?? new HttpError(`${sourceName}: run deadline reached`, { kind: 'deadline' });
      }
      if (wait > 0) await sleep(wait);
      s.times.push(clock());
      s.used += 1;
      stat.requests += 1;

      let retryAfterMs = null;
      try {
        const response = await fetchFn(url, {
          headers: { accept: parse === 'json' ? 'application/json' : 'text/csv,text/plain,*/*', 'user-agent': 'PitchPilot/1.0 (paper-trading research)' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) {
          const header = Number(response.headers?.get?.('retry-after'));
          if (Number.isFinite(header) && header > 0) retryAfterMs = header * 1000;
          // Keep the server's own explanation: it tells "not found" apart from an outage.
          let detail = '';
          try {
            const message = JSON.parse(await response.text())?.error;
            if (typeof message === 'string') detail = ` (${cleanText(message, 80)})`;
          } catch { /* no readable error body */ }
          throw new HttpError(`${sourceName}: HTTP ${response.status}${detail}`, {
            status: response.status,
            kind: response.status === 429 ? 'rate-limit' : response.status === 404 ? 'not-found' : 'http',
          });
        }
        const text = await response.text();
        if (text.length > MAX_BYTES) throw new HttpError(`${sourceName}: response too large`, { kind: 'invalid' });
        let body = text;
        if (parse === 'json') {
          try {
            body = JSON.parse(text);
          } catch {
            throw new HttpError(`${sourceName}: response was not valid JSON`, { kind: 'invalid' });
          }
        }
        stat.ok += 1;
        return body;
      } catch (error) {
        lastError = error instanceof HttpError
          ? error
          : new HttpError(`${sourceName}: ${error.name === 'TimeoutError' ? 'timed out' : 'network error'}`);
        stat.failed += 1;
        const retryable = lastError.kind === 'network' || lastError.kind === 'rate-limit' || lastError.status >= 500;
        if (!retryable) break;
        if (retryAfterMs !== null && retryAfterMs > maxBackoffMs) {
          s.blocked = true; // The server asked for a long pause: respect it.
          break;
        }
        if (attempt < maxRetries) {
          const delay = retryAfterMs ?? clamp(backoffBaseMs * 2 ** attempt, 0, maxBackoffMs);
          await sleep(delay);
        } else if (lastError.kind === 'rate-limit') {
          s.blocked = true;
        }
      }
    }
    throw lastError;
  }

  const getJson = (name, path) => request(name, path, 'json');
  const getText = (name, path) => request(name, path, 'text');
  return { getJson, getText, stats };
}
