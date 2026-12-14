import type { Recording } from "../../src/core";

function rec(id: string, day: string, title: string, speakers: string[], markdown: string): Recording {
	const map: Record<string, { name: string }> = {};
	speakers.forEach((name, index) => (map["SPEAKER_0" + index] = { name }));
	return {
		id,
		title,
		recording_at: "2026-11-" + day + "T15:00:00.000Z",
		created_at: "2026-11-" + day + "T15:00:00.000Z",
		updated_at: "2026-11-" + day + "T15:00:00.000Z",
		duration: 1800,
		tags: [],
		speakers: map,
		transcript: { segments: speakers.map((name) => ({ speakerName: name, text: name + " shared an update." })) },
		summarizations: { s: { processingStatus: "completed", updatedAt: "2026-11-" + day + "T16:00:00.000Z", v2: { summary: { markdown } } } },
	};
}

export const upgradeRecordings: Recording[] = [
	rec("rec_u1", "02", "Orion kickoff", ["Jordan Lee", "Maya Lin", "Ana Ruiz"], "## Orion Launch\n\nThe Orion launch plan was reviewed with the Kestrel API team.\n\n## Budget Review\n\nBudget is on track.\n\n### Decision Log\n\n- Ship Orion behind a flag."),
	rec("rec_u2", "04", "Kestrel API review", ["Jordan Lee", "Maya"], "## Kestrel API\n\nThe Kestrel API needs pagination before Orion ships.\n\n## Team Updates\n\nNothing new."),
	rec("rec_u3", "06", "Orion status", ["Jordan Lee", "Maya Lin", "Ana Ruiz"], "## Orion Launch\n\nOrion is on schedule. Kestrel API pagination landed.\n\n### Open Questions\n\n- Who owns the Orion runbook?"),
	rec("rec_u4", "09", "Nimbus intro", ["Jordan Lee", "Ravi Shah"], "## Nimbus Pilot\n\nRavi walked through the Nimbus pilot and the Orion dependency."),
];
