export interface SafeJsonResponse<T = Record<string, unknown>> {
  res: Response;
  payload: T;
}

function tryParseJson<T>(rawText: string): T | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    return null;
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    return null;
  }
}

export async function safeFetchJson<T = Record<string, unknown>>(
  url: string,
  init: RequestInit,
  retries = 1
): Promise<SafeJsonResponse<T>> {
  let attempt = 0;
  let lastStatus = 0;
  let lastRawText = "";

  while (attempt <= retries) {
    try {
      const res = await fetch(url, init);
      lastStatus = res.status;
      lastRawText = await res.text();
      const parsed = tryParseJson<T>(lastRawText);

      if (parsed !== null) {
        return { res, payload: parsed };
      }

      // Gateway/container sleep or proxy timeout returned HTML/plain text instead of JSON
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 950));
        attempt += 1;
        continue;
      }

      const snippet = lastRawText.replace(/<[^>]+>/g, " ").trim().slice(0, 120);
      if (res.status === 404 || /page could not/i.test(snippet)) {
        throw new Error(
          "The analytics server endpoint did not respond with JSON (the preview server may be waking up or restarting). Please retry in a moment."
        );
      }
      throw new Error(
        `Unexpected server response (HTTP ${lastStatus}). Please try again in a moment.`
      );
    } catch (err) {
      const isNetworkError =
        err instanceof TypeError ||
        (err instanceof Error && /network|failed to fetch/i.test(err.message));
      if (isNetworkError && attempt < retries) {
        await new Promise((r) => setTimeout(r, 950));
        attempt += 1;
        continue;
      }
      throw err;
    }
  }

  throw new Error(
    `Server returned an unexpected response (HTTP ${lastStatus || 503}). Please retry.`
  );
}
