import type { Recording } from "../src/core";

/**
 * Recording detail shaped from the public API example, with the nested
 * summarization taken from the documented webhook payload.
 */
export function teamStandupRecording(overrides: Partial<Recording> = {}): Recording {
	return {
		id: "rec_abc123",
		title: "Team Standup",
		duration: 1800,
		recording_at: "2026-02-17T15:02:00.000Z",
		created_at: "2026-02-18T11:30:00.000Z",
		updated_at: "2026-02-18T12:00:05.000Z",
		language: "English",
		tags: [
			{ id: "tag_1", name: "meeting", color: "#fff" },
			{ id: "tag_2", name: "product", color: "#000" },
		],
		speakers: {
			SPEAKER_00: { name: "Alice", speakerId: "spk_abc123" },
		},
		transcript: {
			segments: [
				{
					speaker: "SPEAKER_00",
					speakerName: "Alice",
					text: "Let's go over this week's priorities.",
					start: 0,
					end: 3.5,
					originalText: "Let's go over this week's priorities.",
				},
				{
					speaker: "SPEAKER_01",
					text: "Sounds good.",
					start: 3.5,
					end: 4.2,
				},
			],
		},
		summarizations: {
			sum_old: {
				summarizationId: "sum_old",
				processingStatus: "completed",
				updatedAt: "2026-02-18T11:00:00.000Z",
				v2: {
					summary: { markdown: "Older summary that should lose." },
					actionItems: { actionItems: [{ title: "Old task", status: "TODO" }] },
				},
			},
			sum_456: {
				id: "row_789",
				summarizationId: "sum_456",
				processingStatus: "completed",
				createdAt: "2026-02-18T12:00:00.000Z",
				updatedAt: "2026-02-18T12:00:05.000Z",
				v2: {
					summary: {
						title: "Team Standup",
						emoji: "clipboard",
						markdown: "## Key Decisions\n\nShip the notes plugin.",
						bulletPoints: ["Ship v2 by Friday", "Review design docs"],
					},
					actionItems: {
						version: "3",
						actionItems: [
							{
								id: "subtask_1",
								parentTaskId: "task_1",
								title: "Ship v2 by Friday",
								dueDate: "2026-02-20",
								status: "TODO",
								globalActionItemId: "gai_001",
								isCompleted: false,
								is_completed: false,
							},
							{
								id: "subtask_2",
								title: "Send the recap",
								status: "COMPLETED",
								isCompleted: true,
								is_completed: true,
							},
							{
								id: "subtask_3",
								title: "Draft the spec",
								status: "IN_PROGRESS",
								isCompleted: false,
							},
						],
					},
				},
			},
		},
		...overrides,
	};
}
