import { describe, expect, it } from "vitest";
import {
	API_KEY_SECRET_ID,
	MISSING_API_KEY_MESSAGE,
	MISSING_OWNER_MESSAGE,
	apiKeyPlaceholder,
	apiKeyState,
	linkExistingSecret,
	migrateApiKey,
	resolveApiKey,
	saveApiKeyInput,
	syncBlocker,
	type SecretStore,
} from "../src/core";

function store(initial: Record<string, string> = {}): SecretStore & { values: Map<string, string> } {
	const values = new Map(Object.entries(initial));
	return {
		values,
		getSecret: (id) => values.get(id) ?? null,
		setSecret: (id, secret) => void values.set(id, secret),
	};
}

describe("single API key field", () => {
	it("saves a pasted key to secret storage under heypocket-api-key and keeps it out of settings", () => {
		const secrets = store();
		const next = saveApiKeyInput("  pk_demo_123  ", { apiKeySecretName: "", apiKey: "" }, secrets);
		expect(next).toEqual({ apiKeySecretName: API_KEY_SECRET_ID, apiKey: "" });
		expect(secrets.values.get("heypocket-api-key")).toBe("pk_demo_123");
		expect(resolveApiKey(next, secrets)).toBe("pk_demo_123");
		expect(apiKeyState(next, secrets)).toBe("saved");
	});

	it("falls back to plaintext only without secret storage", () => {
		const next = saveApiKeyInput("pk_demo_123", { apiKeySecretName: "", apiKey: "" }, null);
		expect(next.apiKey).toBe("pk_demo_123");
		expect(apiKeyState(next, null)).toBe("plaintext");
	});

	it("ignores a blank field so a saved key is never cleared by accident", () => {
		const settings = { apiKeySecretName: API_KEY_SECRET_ID, apiKey: "" };
		expect(saveApiKeyInput("   ", settings, store())).toEqual(settings);
	});

	it("keeps an existing linked secret working until a new key is pasted", () => {
		const secrets = store({ "my-pocket": "pk_linked" });
		const linked = linkExistingSecret("my-pocket", { apiKeySecretName: "", apiKey: "" });
		expect(resolveApiKey(linked, secrets)).toBe("pk_linked");
		expect(apiKeyState(linked, secrets)).toBe("linked");
		expect(apiKeyPlaceholder("linked", "my-pocket")).toContain("my-pocket");
		const replaced = saveApiKeyInput("pk_new", linked, secrets);
		expect(resolveApiKey(replaced, secrets)).toBe("pk_new");
		expect(secrets.values.get("my-pocket")).toBe("pk_linked");
	});

	it("moves an old plaintext key into secret storage once without overwriting a linked secret", () => {
		const secrets = store();
		const moved = migrateApiKey({ apiKeySecretName: "", apiKey: "pk_old" }, secrets);
		expect(moved).toEqual({ apiKeySecretName: API_KEY_SECRET_ID, apiKey: "" });
		expect(secrets.values.get(API_KEY_SECRET_ID)).toBe("pk_old");
		expect(migrateApiKey(moved ?? { apiKeySecretName: "", apiKey: "" }, secrets)).toBeNull();

		const linked = store({ "my-pocket": "pk_linked" });
		expect(migrateApiKey({ apiKeySecretName: "my-pocket", apiKey: "pk_old" }, linked)).toEqual({ apiKeySecretName: "my-pocket", apiKey: "" });
		expect(linked.values.get("my-pocket")).toBe("pk_linked");
		expect(migrateApiKey({ apiKeySecretName: "", apiKey: "pk_old" }, null)).toBeNull();
	});
});

describe("your name in quick setup", () => {
	it("blocks a sync with a clear prompt until the key and your name are set", () => {
		expect(syncBlocker({ apiKey: "", ownerName: "Jordan Lee" })).toBe(MISSING_API_KEY_MESSAGE);
		expect(syncBlocker({ apiKey: "pk", ownerName: "  " })).toBe(MISSING_OWNER_MESSAGE);
		expect(MISSING_OWNER_MESSAGE).toContain("Add your name");
		expect(syncBlocker({ apiKey: "pk", ownerName: "Jordan Lee" })).toBeNull();
	});
});
