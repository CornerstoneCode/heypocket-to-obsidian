import { describe, expect, it, vi } from "vitest";
import vault132 from "./fixtures-vault-1.3.2.json";
import { applyMindMap } from "../src/vault-sync";
import { fakeVault } from "./helpers/fake-vault";

vi.mock("obsidian", () => {
	class File {
		path = "";
		basename = "";
		get extension(): string {
			const dot = this.path.lastIndexOf(".");
			return dot < 0 ? "" : this.path.slice(dot + 1);
		}
	}
	class Folder {
		path = "";
		children: unknown[] = [];
	}
	class Notice {
		constructor(message: string) {
			void message;
		}
	}
	return {
		Notice,
		TFile: File,
		TFolder: Folder,
		requireApiVersion: () => true,
		normalizePath: (path: string) => path.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/+|\/+$/g, ""),
		requestUrl: () => {
			throw new Error("network is not used here");
		},
	};
});

const settings = {
	enableMindMap: true,
	mindMapFolder: "HeyPocket/Mind Map",
	mindMapGraphLinks: true,
	mindMapCanvas: true,
	mindMapRecentDays: 90,
	ownerName: "Jordan Lee",
	threadMinRecordings: 3,
	maxThreads: 15,
	threadIgnoreTerms: "",
	speakerAliases: "",
	folder: "HeyPocket",
};

const userEdit = "\n\nMy own budget notes that should never be lost.\n";

function upgradedVault() {
	const vault = fakeVault(vault132);
	const budget = "HeyPocket/Mind Map/Topics/Budget Review.md";
	vault.files.set(budget, (vault.files.get(budget) ?? "") + userEdit);
	return vault;
}

describe("upgrade from a 1.3.2 vault", () => {
	it("retires generated topic hubs, keeps edited ones, and moves notes to threads", async () => {
		const vault = upgradedVault();
		const result = await applyMindMap(vault.app(), settings, []);
		expect(result.errors).toEqual([]);
		const paths = [...vault.files.keys()].sort();

		for (const name of ["Decision Log", "Kestrel API", "Nimbus Pilot", "Open Questions", "Orion Launch", "Team Updates"]) {
			expect(paths).not.toContain(`HeyPocket/Mind Map/Topics/${name}.md`);
		}
		expect(vault.files.get("HeyPocket/Mind Map/Topics/Budget Review.md")).toContain("My own budget notes");

		expect(paths).not.toContain("HeyPocket/Mind Map/People/Jordan Lee.md");
		expect(paths).not.toContain("HeyPocket/Mind Map/People/Maya.md");
		expect(paths).not.toContain("HeyPocket/Mind Map/People/Ravi Shah.md");
		expect(paths).toContain("HeyPocket/Mind Map/People/Maya Lin.md");
		expect(paths).toContain("HeyPocket/Mind Map/People/Ana Ruiz.md");
		expect(paths).toContain("HeyPocket/Mind Map/Threads/Orion.md");
		expect(paths).toContain("HeyPocket/Mind Map/HeyPocket Decisions.md");

		for (const note of ["Orion kickoff", "Kestrel API review", "Orion status", "Nimbus intro"]) {
			const body = vault.files.get(`HeyPocket/${note}.md`) ?? "";
			expect(body).not.toContain("Topics:");
			expect(body).not.toContain("People/Jordan Lee");
			expect(body.match(/## Connections/g)?.length).toBe(1);
		}
		expect(vault.files.get("HeyPocket/Orion status.md")).toContain("[[HeyPocket/Mind Map/Threads/Orion|Orion]]");
		expect(vault.files.get("HeyPocket/Kestrel API review.md")).toContain("[[HeyPocket/Mind Map/People/Maya Lin|Maya Lin]]");
		expect(vault.files.get("HeyPocket/Nimbus intro.md")).toContain("People: Ravi Shah");

		const canvas = vault.files.get("HeyPocket/Mind Map/HeyPocket Mind Map.canvas") ?? "";
		expect(canvas).not.toContain("/Topics/");
		expect(canvas).toContain("/Threads/Orion");
		expect(result.hubsRetired).toBeGreaterThan(0);
		expect(result.notesRelinked).toBe(4);
	});

	it("changes nothing on the next sync", async () => {
		const vault = upgradedVault();
		await applyMindMap(vault.app(), settings, []);
		const before = new Map(vault.files);
		vault.writes.length = 0;
		vault.trashed.length = 0;
		const again = await applyMindMap(vault.app(), settings, []);
		expect(again.errors).toEqual([]);
		expect(vault.writes).toEqual([]);
		expect(vault.trashed).toEqual([]);
		expect(new Map(vault.files)).toEqual(before);
	});

	it("never overwrites a Decisions note you wrote yourself", async () => {
		const vault = upgradedVault();
		vault.files.set("HeyPocket/Mind Map/HeyPocket Decisions.md", "# Decisions\n\nMine.\n");
		await applyMindMap(vault.app(), settings, []);
		expect(vault.files.get("HeyPocket/Mind Map/HeyPocket Decisions.md")).toBe("# Decisions\n\nMine.\n");
	});
});
