import { API_BASE_URL, type ApiEnvelope, type Recording } from "./types";

export interface HttpRequest {
	url: string;
	method: "GET";
	headers: Record<string, string>;
}

export interface HttpResponse {
	status: number;
	headers: Record<string, string>;
	body: string;
}

export type HttpRequester = (request: HttpRequest) => Promise<HttpResponse>;

export interface PocketClientOptions {
	apiKey: string;
	request: HttpRequester;
	/** Pauses for ms. Must reject with SyncCancelledError when the signal aborts. Defaults to defaultSleep. */
	sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
	now?: () => number;
	/** Random number in [0, 1) for backoff jitter. Defaults to Math.random. */
	random?: () => number;
	/** Tries per request when Pocket names no wait. Default 8 for a 429 and 5 for a 502, 503, 504, or network error. */
	maxAttempts?: number;
	/** Most time one client spends waiting on 429, 502, 503, and 504 in total. Default 10 minutes. */
	waitBudgetMs?: number;
	/** Aborting this cancels a wait in progress and stops further requests. */
	signal?: AbortSignal;
	/** Called just before each pause, so the caller can tell the user. */
	onWait?: (event: WaitEvent) => void;
}

export interface ListRecordingsQuery {
	startDate?: string;
	endDate?: string;
	tagIds?: string;
	limit?: number;
}

export interface GetRecordingOptions {
	includeTranscript: boolean;
	includeSummarizations?: boolean;
}

export class PocketApiError extends Error {
	readonly status: number | undefined;
	readonly errorCode: string | undefined;
	readonly retryable: boolean;

	constructor(message: string, status?: number, errorCode?: string, retryable = false) {
		super(message);
		this.name = "PocketApiError";
		this.status = status;
		this.errorCode = errorCode;
		this.retryable = retryable;
	}
}

const DEFAULT_MAX_ATTEMPTS = 5;
/** Tries per request when a 429 arrives without any wait time from Pocket. */
const RATE_LIMIT_HEADERLESS_ATTEMPTS = 8;
/** Tries per request when Pocket does name a wait. A safety net, since the wait budget normally ends it first. */
const MAX_TRIES_PER_REQUEST = 60;
/** Total time one sync spends waiting on 429, 502, 503, and 504 before it saves its progress and stops. */
export const DEFAULT_WAIT_BUDGET_MS = 10 * 60_000;
/** Pause before the next request once this many or fewer requests remain in the rate limit window. */
export const RATE_LIMIT_LOW_WATER = 2;
/** Status codes that mean HeyPocket or its gateway is briefly unavailable. */
const TRANSIENT_STATUSES = new Set([502, 503, 504]);
/** Shown when HeyPocket keeps answering 502, 503, or 504 after every retry. */
export const UNAVAILABLE_MESSAGE = "HeyPocket is temporarily unavailable. Try again in a few minutes.";
/** Shown when HeyPocket keeps answering 429 until the wait budget is spent. */
export const RATE_LIMITED_MESSAGE =
	"HeyPocket is still asking us to slow down. Notes saved so far are kept, and the next sync continues where this one stopped.";
const MAX_PAGES = 1000;
/** The longest pause taken to stay under the limit before Pocket has said no. */
const MAX_PACING_DELAY_MS = 60_000;
const BACKOFF_BASE_MS = 1000;
const BACKOFF_CAP_MS = 60_000;
/** A server named wait is never shorter than this, so "Retry-After: 0" cannot turn into a tight loop. */
const MIN_SERVER_WAIT_MS = 1000;
/** Waits shorter than this are not worth a notice. */
export const NOTICE_MIN_WAIT_MS = 5000;
/** Any x-ratelimit-reset below this cannot be a Unix time in seconds (that was 2001), so it is read as seconds from now. */
const UNIX_SECONDS_FLOOR = 1_000_000_000;

export type WaitKind = "rate-limit" | "unavailable" | "network" | "pacing";

export interface WaitEvent {
	/** How long the client is about to pause, in milliseconds. */
	ms: number;
	kind: WaitKind;
	status?: number;
}

/** Thrown when the sync is cancelled, for example because the plugin was turned off during a wait. */
export class SyncCancelledError extends Error {
	constructor() {
		super("HeyPocket sync was cancelled.");
		this.name = "SyncCancelledError";
	}
}

/** True for a 401 or 403, the only errors that stop a sync outright. */
export function isAuthError(error: unknown): boolean {
	return error instanceof PocketApiError && (error.status === 401 || error.status === 403);
}

/** True when the sync should pause and finish later: a 429, a 502, 503, or 504, or a network failure. */
export function isDeferrable(error: unknown): boolean {
	return error instanceof PocketApiError && error.retryable;
}

/**
 * Pocket public API client.
 *
 * Uses only documented paths:
 * - GET /public/recordings
 * - GET /public/recordings/{id}
 *
 * 429, 502, 503, and 504 are retried. The wait is the time Pocket names, either Retry-After
 * (seconds or an HTTP date) or x-ratelimit-reset. Without either, the wait grows exponentially
 * from one second to 60 seconds, with jitter. Waiting is bounded by one budget per client
 * (DEFAULT_WAIT_BUDGET_MS). When the next wait would not fit, the request fails with a retryable
 * error, so the caller can keep what it has and let the next sync continue. A wait that is
 * cancelled through the signal throws SyncCancelledError.
 *
 * 401 and 403 are never retried. A 500 or other status is not retried either.
 *
 * Pacing: requests always run one at a time. When x-ratelimit-remaining drops to
 * RATE_LIMIT_LOW_WATER or below, the next request waits until x-ratelimit-reset
 * (capped at 60 seconds), so a long sync slows down before it hits the limit.
 */
export class PocketClient {
	private readonly apiKey: string;
	private readonly request: HttpRequester;
	private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
	private readonly now: () => number;
	private readonly random: () => number;
	private readonly maxAttempts: number | undefined;
	private readonly waitBudgetMs: number;
	private readonly signal: AbortSignal | undefined;
	private readonly onWait: ((event: WaitEvent) => void) | undefined;
	/** Time spent so far on 429, 502, 503, and 504 waits. */
	private waitedMs = 0;
	/** Epoch milliseconds before which the next request waits. */
	private pauseUntil = 0;

	constructor(options: PocketClientOptions) {
		this.apiKey = options.apiKey.trim();
		this.request = options.request;
		this.sleep = options.sleep ?? defaultSleep;
		this.now = options.now ?? Date.now;
		this.random = options.random ?? Math.random;
		this.maxAttempts = options.maxAttempts;
		this.waitBudgetMs = options.waitBudgetMs ?? DEFAULT_WAIT_BUDGET_MS;
		this.signal = options.signal;
		this.onWait = options.onWait;
	}

	async listRecordings(query: ListRecordingsQuery = {}): Promise<Recording[]> {
		const limit = clampLimit(query.limit ?? 100);
		const recordings: Recording[] = [];
		let page = 1;

		while (page <= MAX_PAGES) {
			const params = new URLSearchParams();
			params.set("page", String(page));
			params.set("limit", String(limit));
			if (query.startDate) params.set("start_date", query.startDate);
			if (query.endDate) params.set("end_date", query.endDate);
			if (query.tagIds) params.set("tag_ids", query.tagIds);

			const body = await this.getJson<Recording[]>(`/public/recordings?${params.toString()}`);
			const pageItems = body.data ?? [];
			recordings.push(...pageItems);

			if (!shouldFetchNextPage(body.pagination, pageItems.length, limit)) break;
			page += 1;
		}

		return recordings;
	}

	/**
	 * One list request with `limit=1`. Does not page. Retries a 429, 502, 503, or 504 like a sync
	 * does, within the client's wait budget. A network failure is reported at once.
	 * Used by the Test connection button.
	 */
	async probeConnection(): Promise<{ total: number | null; remaining: string | null; limit: string | null }> {
		if (!this.apiKey) {
			throw new PocketApiError("API key is empty.");
		}
		const response = await this.fetchWithRetry(`${API_BASE_URL}/public/recordings?page=1&limit=1`, false);
		const body = parseEnvelope<Recording[]>(response);
		const total = body.pagination?.total;
		return {
			total: typeof total === "number" && Number.isFinite(total) ? total : null,
			remaining: cleanHeader(headerValue(response.headers, "x-ratelimit-remaining")),
			limit: cleanHeader(headerValue(response.headers, "x-ratelimit-limit")),
		};
	}

	async getRecording(id: string, options: GetRecordingOptions): Promise<Recording> {
		const trimmed = id.trim();
		if (!trimmed) {
			throw new PocketApiError("Recording id is empty.");
		}
		const params = new URLSearchParams();
		params.set("include_transcript", options.includeTranscript ? "true" : "false");
		params.set("include_summarizations", options.includeSummarizations === false ? "false" : "true");
		const body = await this.getJson<Recording>(
			`/public/recordings/${encodeURIComponent(trimmed)}?${params.toString()}`,
		);
		if (!body.data) {
			throw new PocketApiError(`Recording ${trimmed} did not include a data object.`, 200);
		}
		if (!body.data.id) body.data.id = trimmed;
		return body.data;
	}

	private async getJson<T>(path: string): Promise<ApiEnvelope<T>> {
		if (!this.apiKey) {
			throw new PocketApiError("API key is empty.");
		}
		return parseEnvelope<T>(await this.fetchWithRetry(`${API_BASE_URL}${path}`, true));
	}

	/** One request, repeated while Pocket answers 429, 502, 503, or 504, until it answers or the budget is spent. */
	private async fetchWithRetry(url: string, retryNetwork: boolean): Promise<HttpResponse> {
		let tries = 0;
		for (;;) {
			this.throwIfCancelled();
			let response: HttpResponse;
			try {
				response = await this.send(url);
			} catch (error) {
				if (error instanceof SyncCancelledError) throw error;
				tries += 1;
				const failure = new PocketApiError(networkMessage(error), undefined, undefined, true);
				if (!retryNetwork || tries >= (this.maxAttempts ?? DEFAULT_MAX_ATTEMPTS)) throw failure;
				await this.wait(backoffDelayMs(tries - 1, this.random), "network");
				continue;
			}

			const kind = retryKind(response.status);
			if (!kind) return response;
			tries += 1;

			const named = serverWaitMs(response.headers, this.now());
			const failure =
				kind === "rate-limit"
					? new PocketApiError(RATE_LIMITED_MESSAGE, response.status, undefined, true)
					: new PocketApiError(UNAVAILABLE_MESSAGE, response.status, undefined, true);
			const headerlessCap = this.maxAttempts ?? (kind === "rate-limit" ? RATE_LIMIT_HEADERLESS_ATTEMPTS : DEFAULT_MAX_ATTEMPTS);
			if (named === undefined ? tries >= headerlessCap : tries >= MAX_TRIES_PER_REQUEST) throw failure;

			const ms =
				named === undefined ? backoffDelayMs(tries - 1, this.random) : Math.max(named, MIN_SERVER_WAIT_MS);
			if (this.waitedMs + ms > this.waitBudgetMs) throw failure;
			this.waitedMs += ms;
			await this.wait(ms, kind, response.status);
		}
	}

	private async wait(ms: number, kind: WaitKind, status?: number): Promise<void> {
		this.throwIfCancelled();
		this.onWait?.(status === undefined ? { ms, kind } : { ms, kind, status });
		await this.sleep(ms, this.signal);
	}

	private throwIfCancelled(): void {
		if (this.signal?.aborted) throw new SyncCancelledError();
	}

	/**
	 * One GET. Waits first when the previous response said the rate limit window is almost used up,
	 * then records the new rate limit headers for the request after this one.
	 */
	private async send(url: string): Promise<HttpResponse> {
		const wait = this.pauseUntil - this.now();
		this.pauseUntil = 0;
		if (wait > 0) await this.wait(Math.min(wait, MAX_PACING_DELAY_MS), "pacing");
		const response = await this.request({
			url,
			method: "GET",
			headers: {
				Authorization: `Bearer ${this.apiKey}`,
				Accept: "application/json",
			},
		});
		// A 429 already waits through the retry loop, so pacing applies only to other responses.
		const pause = response.status === 429 ? 0 : pacingDelayMs(response.headers, this.now());
		if (pause > 0) this.pauseUntil = this.now() + pause;
		return response;
	}
}

function retryKind(status: number): "rate-limit" | "unavailable" | null {
	if (status === 429) return "rate-limit";
	if (TRANSIENT_STATUSES.has(status)) return "unavailable";
	return null;
}

/**
 * How long to wait before the next request, from the rate limit headers of the last response.
 * Zero unless x-ratelimit-remaining is at or below RATE_LIMIT_LOW_WATER. Then it is the time until
 * x-ratelimit-reset, capped at 60 seconds, or one second when the reset header is missing.
 */
export function pacingDelayMs(headers: Record<string, string>, now: number): number {
	const remainingRaw = headerValue(headers, "x-ratelimit-remaining")?.trim();
	if (!remainingRaw || !/^\d+$/.test(remainingRaw)) return 0;
	if (Number(remainingRaw) > RATE_LIMIT_LOW_WATER) return 0;
	const reset = headerValue(headers, "x-ratelimit-reset");
	const fromReset = reset === undefined ? undefined : delayFromRateLimitReset(reset, now);
	return Math.min(fromReset ?? 1000, MAX_PACING_DELAY_MS);
}

/**
 * The wait Pocket asked for, in milliseconds, or undefined when it named none. Retry-After
 * (seconds or an HTTP date) wins over x-ratelimit-reset. Never capped here: the caller compares it
 * with its wait budget instead of quietly retrying too early.
 */
export function serverWaitMs(headers: Record<string, string>, now: number): number | undefined {
	const retryAfter = headerValue(headers, "retry-after");
	if (retryAfter !== undefined) {
		const fromRetryAfter = delayFromRetryAfter(retryAfter, now);
		if (fromRetryAfter !== undefined) return fromRetryAfter;
	}
	const reset = headerValue(headers, "x-ratelimit-reset");
	if (reset !== undefined) return delayFromRateLimitReset(reset, now);
	return undefined;
}

/** Exponential wait with jitter: 1s, 2s, 4s and so on up to 60s, each between half and all of that. */
export function backoffDelayMs(attempt: number, random: () => number = Math.random): number {
	const base = Math.min(BACKOFF_BASE_MS * 2 ** attempt, BACKOFF_CAP_MS);
	return Math.round(base * (0.5 + 0.5 * random()));
}

/** A calm sentence for a wait, or null when it is too short to mention. */
export function waitNoticeText(event: WaitEvent): string | null {
	if (event.ms < NOTICE_MIN_WAIT_MS) return null;
	const seconds = Math.ceil(event.ms / 1000);
	const span = seconds < 90 ? `${seconds}s` : `${Math.ceil(seconds / 60)} min`;
	if (event.kind === "unavailable") return `HeyPocket is temporarily unavailable, trying again in ${span}.`;
	if (event.kind === "network") return `HeyPocket could not be reached, trying again in ${span}.`;
	return `HeyPocket asked us to slow down, resuming in ${span}.`;
}

function delayFromRetryAfter(retryAfter: string, now: number): number | undefined {
	const trimmed = retryAfter.trim();
	if (!trimmed) return undefined;
	const seconds = Number(trimmed);
	if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
	const parsed = Date.parse(trimmed);
	if (!Number.isNaN(parsed)) return Math.max(parsed - now, 0);
	return undefined;
}

/**
 * x-ratelimit-reset is read as a Unix time in seconds. A value too small to be a Unix time is read
 * as seconds from now, so a relative reset is never mistaken for a time long past.
 */
function delayFromRateLimitReset(value: string, now: number): number | undefined {
	const trimmed = value.trim();
	if (!/^\d+(\.\d+)?$/.test(trimmed)) return undefined;
	const seconds = Number(trimmed);
	if (!Number.isFinite(seconds)) return undefined;
	if (seconds < UNIX_SECONDS_FLOOR) return seconds * 1000;
	return Math.max(seconds * 1000 - now, 0);
}

export function headerValue(headers: Record<string, string>, name: string): string | undefined {
	const target = name.toLowerCase();
	for (const [key, value] of Object.entries(headers)) {
		if (key.toLowerCase() === target) return value;
	}
	return undefined;
}

function parseEnvelope<T>(response: HttpResponse): ApiEnvelope<T> {
	let parsed: ApiEnvelope<T> | null = null;
	if (response.body.trim()) {
		try {
			parsed = JSON.parse(response.body) as ApiEnvelope<T>;
		} catch {
			throw new PocketApiError(`Pocket returned a non-JSON response (${response.status}).`, response.status);
		}
	}

	if (response.status === 401) {
		throw new PocketApiError(apiMessage(parsed, "Pocket rejected the API key."), 401, parsed?.error_code);
	}
	if (response.status === 403) {
		throw new PocketApiError(apiMessage(parsed, "Pocket denied access. Check that this API key can read recordings."), 403, parsed?.error_code);
	}
	if (response.status === 404) {
		throw new PocketApiError(apiMessage(parsed, "Recording was not found."), 404, parsed?.error_code);
	}
	if (response.status === 429) {
		throw new PocketApiError(apiMessage(parsed, "Pocket rate limit reached."), 429, parsed?.error_code, true);
	}
	if (response.status < 200 || response.status >= 300) {
		throw new PocketApiError(
			apiMessage(parsed, `Pocket request failed (${response.status}).`),
			response.status,
			parsed?.error_code,
		);
	}
	if (!parsed) {
		throw new PocketApiError("Pocket returned an empty response.", response.status);
	}
	if (parsed.success === false) {
		throw new PocketApiError(apiMessage(parsed, "Pocket request failed."), response.status, parsed.error_code);
	}
	return parsed;
}

function apiMessage(parsed: ApiEnvelope<unknown> | null, fallback: string): string {
	const error = parsed?.error?.trim();
	if (!error) return fallback;
	const code = parsed?.error_code?.trim();
	return code ? `${error} (${code})` : error;
}

function networkMessage(error: unknown): string {
	if (error instanceof Error && error.message.trim()) {
		return `Network error: ${error.message}`;
	}
	return "Network error while calling Pocket.";
}

function cleanHeader(value: string | undefined): string | null {
	const trimmed = value?.trim();
	return trimmed ? trimmed : null;
}

function clampLimit(limit: number): number {
	if (!Number.isFinite(limit) || limit < 1) return 20;
	return Math.min(Math.floor(limit), 100);
}

function shouldFetchNextPage(
	pagination: ApiEnvelope<unknown>["pagination"],
	pageCount: number,
	limit: number,
): boolean {
	if (pageCount === 0) return false;
	if (pagination?.has_more === true) return true;
	if (pagination?.has_more === false) return false;
	if (pagination?.total_pages && pagination.page && pagination.page >= pagination.total_pages) return false;
	return pageCount >= limit;
}

/**
 * Wait with the window timer so Obsidian can run this in a popout window.
 * Outside Obsidian, pass `sleep` in the client options. Tests do that too.
 */
export function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(new SyncCancelledError());
			return;
		}
		const onAbort = (): void => {
			window.clearTimeout(timer);
			reject(new SyncCancelledError());
		};
		const timer = window.setTimeout(() => {
			signal?.removeEventListener("abort", onAbort);
			resolve();
		}, ms);
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}
