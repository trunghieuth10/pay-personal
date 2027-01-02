const retryDelays = [300, 800];

function waitForRetry(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    }
    if (signal?.aborted) cancel();
    else signal?.addEventListener('abort', cancel, { once: true });
  });
}

// Retry reads only. A lost response to a payment mutation does not mean it failed,
// so mutations run at most once — bounded by a 15s timeout so UI buttons never hang forever.
export async function fetchWithRetry(path: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    const caller = init.signal;
    if (caller?.aborted) throw caller.reason ?? new DOMException('Aborted', 'AbortError');
    if (caller) return fetch(path, init);
    const isHeavyMutation = /\/(restore|import|auto-match|sync|apply|batch|reset|extract-receipt)(\/|\?|$)/i.test(path);
    const timeoutMs = isHeavyMutation ? 60_000 : 15_000;
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new DOMException(`Yêu cầu quá thời gian chờ (${Math.round(timeoutMs / 1000)}s)`, 'TimeoutError')),
      timeoutMs,
    );
    try {
      return await fetch(path, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  for (let attempt = 0; ; attempt++) {
    const caller = init.signal;
    if (caller?.aborted) throw caller.reason ?? new DOMException('Aborted', 'AbortError');
    // Respect callers with their own deadline (e.g. the 2.5s diagnostics budget).
    const controller = caller ? null : new AbortController();
    const timer = controller ? setTimeout(() => controller.abort(), 15_000) : undefined;
    const delay = retryDelays[attempt];
    try {
      const response = await fetch(path, { ...init, signal: caller ?? controller?.signal });
      if (delay === undefined || response.status < 502 || response.status > 504) return response;
      void response.body?.cancel().catch(() => {});
    } catch (error) {
      const networkError =
        error instanceof TypeError ||
        (error instanceof Error &&
          (error.name === 'NetworkError' || /failed to fetch|network request failed|load failed/i.test(error.message)));
      if (caller?.aborted || delay === undefined || (!controller?.signal.aborted && !networkError)) throw error;
    } finally {
      clearTimeout(timer);
    }
    await waitForRetry(delay, caller);
  }
}
