/**
 * API key storage rules, without Obsidian imports so they can be tested.
 *
 * The key lives in Obsidian secret storage under API_KEY_SECRET_ID. Pasting a key into the
 * API key field saves it there with no ID prompt. A vault that already links a different secret
 * keeps using it until a new key is pasted. Plaintext in data.json is only a fallback for Obsidian
 * versions that have no secret storage.
 */

export const API_KEY_SECRET_ID = "heypocket-api-key";

/** The part of Obsidian's SecretStorage this plugin uses. */
export interface SecretStore {
	getSecret(id: string): string | null;
	setSecret(id: string, secret: string): void;
}

export interface ApiKeySettings {
	/** ID of the Obsidian secret that holds the key. Empty when no secret is linked. */
	apiKeySecretName: string;
	/** Plaintext fallback, used only when secret storage is unavailable. */
	apiKey: string;
}

export type ApiKeyState = "missing" | "saved" | "linked" | "plaintext";

/**
 * The key to send to HeyPocket. A linked secret wins, then the plaintext key in data.json, then
 * the secret every version since 1.3.0 saves a pasted key under. Each place a past version could
 * have kept the key is tried, so an update never loses a working connection.
 */
export function resolveApiKey(settings: ApiKeySettings, store: SecretStore | null): string {
	const name = settings.apiKeySecretName.trim();
	if (name) {
		const linked = readStoredSecret(store, name);
		if (linked) return linked;
	}
	const plaintext = settings.apiKey.trim();
	if (plaintext) return plaintext;
	if (name !== API_KEY_SECRET_ID) return readStoredSecret(store, API_KEY_SECRET_ID);
	return "";
}

function readStoredSecret(store: SecretStore | null, id: string): string {
	if (!store) return "";
	try {
		const secret = store.getSecret(id);
		return typeof secret === "string" ? secret.trim() : "";
	} catch {
		return "";
	}
}

/**
 * Save a pasted key. With secret storage it goes under API_KEY_SECRET_ID and the settings point
 * there. Without it, the key is kept as the plaintext fallback. A blank value changes nothing,
 * so clearing the field never deletes a saved key by accident.
 */
export function saveApiKeyInput(value: string, settings: ApiKeySettings, store: SecretStore | null): ApiKeySettings {
	const trimmed = value.trim();
	if (!trimmed) return { ...settings };
	if (store) {
		store.setSecret(API_KEY_SECRET_ID, trimmed);
		return { apiKeySecretName: API_KEY_SECRET_ID, apiKey: "" };
	}
	return { apiKeySecretName: settings.apiKeySecretName, apiKey: trimmed };
}

/** Link an existing secret picked with Link... in the Advanced settings. */
export function linkExistingSecret(id: string | null, settings: ApiKeySettings): ApiKeySettings {
	const name = (id ?? "").trim();
	if (!name) return { ...settings, apiKeySecretName: "" };
	return { apiKeySecretName: name, apiKey: "" };
}

/**
 * Move a plaintext key from an older version into secret storage. The plaintext copy is removed
 * only after the secret reads back with the same key. A secret that already holds a different key
 * is never overwritten, and then the plaintext key stays where it is, so no stored key is ever
 * lost. Returns null when nothing needs to change.
 */
export function migrateApiKey(settings: ApiKeySettings, store: SecretStore | null): ApiKeySettings | null {
	const legacy = settings.apiKey.trim();
	if (!legacy || !store) return null;
	const name = settings.apiKeySecretName.trim() || API_KEY_SECRET_ID;
	const current = readStoredSecret(store, name);
	if (current && current !== legacy) return null;
	if (!current) store.setSecret(name, legacy);
	if (readStoredSecret(store, name) !== legacy) return null;
	return { apiKeySecretName: name, apiKey: "" };
}

/** What the API key field should tell you. */
export function apiKeyState(settings: ApiKeySettings, store: SecretStore | null): ApiKeyState {
	const name = settings.apiKeySecretName.trim();
	if (name && readStoredSecret(store, name)) return name === API_KEY_SECRET_ID ? "saved" : "linked";
	if (settings.apiKey.trim()) return "plaintext";
	if (readStoredSecret(store, API_KEY_SECRET_ID)) return "saved";
	return "missing";
}

/** Placeholder text for the API key field, so a saved key is visible without showing it. */
export function apiKeyPlaceholder(state: ApiKeyState, secretName: string): string {
	if (state === "saved") return "Key saved. Paste a new key to replace it";
	if (state === "linked") return `Using secret ${secretName.trim()}. Paste a key to replace it`;
	if (state === "plaintext") return "Key saved. Paste a new key to replace it";
	return "Paste your HeyPocket API key";
}

/**
 * Why a sync cannot start, or null when it can. Only a missing API key stops a sync. A missing
 * name never does: sync runs, and the plugin only suggests adding it (see MISSING_OWNER_MESSAGE).
 */
export function syncBlocker(input: { apiKey: string }): string | null {
	if (!input.apiKey.trim()) return MISSING_API_KEY_MESSAGE;
	return null;
}

export const MISSING_API_KEY_MESSAGE = "Add your HeyPocket API key in HeyPocket Sync settings, under Quick setup.";
export const MISSING_OWNER_MESSAGE =
	"HeyPocket Sync is syncing as usual. Tip: add your name under Quick setup so items Pocket assigns to \"me\" show your name.";
