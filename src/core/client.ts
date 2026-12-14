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
	sleep?: (ms: number) => Promise<void>;
	now?: () => number;
	maxAttempts?: number;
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
const PROBE_MAX_ATTEMPTS = 3;
/** Pause before the next request once this many or fewer requests remain in the rate limit window. */
export const RATE_LIMIT_LOW_WATER = 2;
/** Status codes that mean HeyPocket or its gateway is briefly unavailable. */
const TRANSIENT_STATUSES = new Set([502, 503, 504]);
/** Shown when HeyPocket keeps answering 502, 503, or 504 after every retry. */
export const UNAVAILABLE_MESSAGE = "HeyPocket is temporarily unavailable. Try again in a few minutes.";
const MAX_PAGES = 1000;
const MAX_HEADER_DELAY_MS = 60_000;
const MAX_BACKOFF_DELAY_MS = 30_000;

/**
 * Pocket public API client.
 *
 * Uses only documented paths:
 * - GET /public/recordings
 * - GET /public/recordings/{id}
 *
 * 429 handling: Retry-After is used when it parses as a delay. Otherwise
 * x-ratelimit-reset (Unix seconds) is used, capped at 60 seconds so a far
 * reset cannot stall the sync. If neither header is usable, the delay is
 * exponential. The same backoff applies to list and detail requests.
 *
 * 502, 503, and 504 are retried with the same backoff, and Retry-After is respected.
 * If they persist, the error carries UNAVAILABLE_MESSAGE.
 *
 * Pacing: requests always run one at a time. When x-ratelimit-remaining drops to
 * RATE_LIMIT_LOW_WATER or below, the next request waits until x-ratelimit-reset
 * (capped at 60 seconds), so a long sync slows down before it hits the limit.
 */
export class PocketClient {
	private readonly apiKey: string;
	private readonly request: HttpRequester;
	private readonly sleep: (ms: number) => Promise<void>;
	private readonly now: () => number;
	private readonly maxAttempts: number;
	/** Epoch milliseconds before which the next request waits. */
	private pauseUntil = 0;

	constructor(options: PocketClientOptions) {
		this.apiKey = options.apiKey.trim();
		this.request = options.request;
		this.sleep = options.sleep ?? defaultSleep;
		this.now = options.now ?? Date.now;
		this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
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
	 * One list request with `limit=1`. Does not page. A 502, 503, or 504 is retried a few times.
	 * Used by the Test connection button.
	 */
	async probeConnection(): Promise<{ total: number | null; remaining: string | null; limit: string | null }> {
		if (!this.apiKey) {
			throw new PocketApiError("API key is empty.");
		}
		const url = `${API_BASE_URL}/public/recordings?page=1&limit=1`;
		let response: HttpResponse | undefined;
		for (let attempt = 0; attempt < PROBE_MAX_ATTEMPTS; attempt++) {
			try {
				response = await this.send(url);
			} catch (error) {
				throw new PocketApiError(networkMessage(error));
			}
			if (!TRANSIENT_STATUSES.has(response.status)) break;
			if (attempt < PROBE_MAX_ATTEMPTS - 1) await this.sleep(retryDelayMs(response.headers, attempt, this.now()));
		}
		if (!response || TRANSIENT_STATUSES.has(response.status)) {
			throw new PocketApiError(UNAVAILABLE_MESSAGE, response?.status, undefined, true);
		}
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
		const url = `${API_BASE_URL}${path}`;
		let lastError: PocketApiError | undefined;

		for (let attempt = 0; attempt < this.maxAttempts; attempt++) {
			let response: HttpResponse;
			try {
				response = await this.send(url);
			} catch (error) {
				lastError = new PocketApiError(networkMessage(error), undefined, undefined, true);
				if (attempt < this.maxAttempts - 1) {
					await this.sleep(retryDelayMs({}, attempt, this.now()));
					continue;
				}
				throw lastError;
			}

			if (response.status === 429 && attempt < this.maxAttempts - 1) {
				await this.sleep(retryDelayMs(response.headers, attempt, this.now()));
				continue;
			}

			if (TRANSIENT_STATUSES.has(response.status)) {
				lastError = new PocketApiError(UNAVAILABLE_MESSAGE, response.status, undefined, true);
				if (attempt < this.maxAttempts - 1) {
					await this.sleep(retryDelayMs(response.headers, attempt, this.now()));
					continue;
				}
				throw lastError;
			}

			return parseEnvelope<T>(response);
		}

		throw lastError ?? new PocketApiError("Pocket rate limit reached.", 429, undefined, true);
	}

	/**
	 * One GET. Waits first when the previous response said the rate limit window is almost used up,
	 * then records the new rate limit headers for the request after this one.
	 */
	private async send(url: string): Promise<HttpResponse> {
		const wait = this.pauseUntil - this.now();
		if (wait > 0) await this.sleep(Math.min(wait, MAX_HEADER_DELAY_MS));
		this.pauseUntil = 0;
		const response = await this.request({
			url,
			method: "GET",
			headers: {
				Authorization: `Bearer ${this.apiKey}`,
				Accept: "application/json",
			},
		});
		// A 429 already waits through retryDelayMs, so pacing applies only to other responses.
		const pause = response.status === 429 ? 0 : pacingDelayMs(response.headers, this.now());
		if (pause > 0) this.pauseUntil = this.now() + pause;
		return response;
	}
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
	return fromReset ?? 1000;
}

export function retryDelayMs(headers: Record<string, string>, attempt: number, now: number): number {
	const retryAfter = headerValue(headers, "retry-after");
	if (retryAfter !== undefined) {
		const fromRetryAfter = delayFromRetryAfter(retryAfter, now);
		if (fromRetryAfter !== undefined) return fromRetryAfter;
	}
	const reset = headerValue(headers, "x-ratelimit-reset");
	if (reset !== undefined) {
		const fromReset = delayFromRateLimitReset(reset, now);
		if (fromReset !== undefined) return fromReset;
	}
	return Math.min(1000 * 2 ** attempt, MAX_BACKOFF_DELAY_MS);
}

function delayFromRetryAfter(retryAfter: string, now: number): number | undefined {
	const seconds = Number(retryAfter);
	if (Number.isFinite(seconds) && seconds >= 0) {
		return Math.min(seconds * 1000, MAX_HEADER_DELAY_MS);
	}
	const parsed = Date.parse(retryAfter);
	if (!Number.isNaN(parsed)) {
		return Math.min(Math.max(parsed - now, 0), MAX_HEADER_DELAY_MS);
	}
	return undefined;
}

function delayFromRateLimitReset(value: string, now: number): number | undefined {
	const trimmed = value.trim();
	if (!/^\d+(\.\d+)?$/.test(trimmed)) return undefined;
	const seconds = Number(trimmed);
	if (!Number.isFinite(seconds)) return undefined;
	return Math.min(Math.max(seconds * 1000 - now, 0), MAX_HEADER_DELAY_MS);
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
export function defaultSleep(ms: number): Promise<void> {
	return new Promise((resolve) => {
		window.setTimeout(resolve, ms);
	});
}
