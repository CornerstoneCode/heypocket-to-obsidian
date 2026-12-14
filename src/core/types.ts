/**
 * Types for the Pocket public API.
 *
 * Recording fields match the documented 200 response for
 * GET /public/recordings and GET /public/recordings/{id}
 * (https://docs.heypocketai.com/docs/api/recordings/list-recordings
 * and https://docs.heypocketai.com/docs/api/recordings/get-recording-details).
 *
 * The public recording schema shows `summarizations` as null and does not
 * expand the object. Nested summary fields follow the webhook payload
 * (https://docs.heypocketai.com/docs/api/webhooks). Current recordings put
 * action items in `v2.actionItems.actions[]` (`label`, assignee, due date,
 * completion). Older recordings use `v2.actionItems.actionItems[]` (`title`,
 * description, subtasks). Snake case aliases are accepted because the rest of
 * the public recording object uses snake case.
 */

export interface RecordedBy {
	display_name?: string;
	email?: string;
	user_id?: string;
}

export interface RecordingTag {
	color?: string;
	id?: string;
	name?: string;
}

export interface Speaker {
	name?: string;
	speakerId?: string;
}

export interface TranscriptSegment {
	end?: number;
	originalText?: string;
	speaker?: string;
	speakerName?: string;
	start?: number;
	text?: string;
}

export interface Transcript {
	segments?: TranscriptSegment[];
}

export interface Translation {
	created_at?: string;
	detected_language?: string;
	error_message?: string;
	id?: string;
	processing_status?: string;
	to_language?: string;
	updated_at?: string;
}

/**
 * One action item from either Pocket shape.
 * Current items use `label`. Older items use `title` and may nest `subtasks`.
 */
export interface ActionItem {
	id?: string;
	parentTaskId?: string;
	title?: string;
	label?: string;
	description?: string;
	context?: string;
	assignee?: string | null;
	dueDate?: string | null;
	priority?: string | null;
	status?: string | null;
	type?: string | null;
	globalActionItemId?: string;
	isCompleted?: boolean;
	is_completed?: boolean;
	subtasks?: Array<ActionItem | null> | null;
	payload?: {
		reminder?: unknown;
	};
}

export interface SummarizationPackage {
	id?: string;
	summarizationId?: string;
	processingStatus?: string;
	processing_status?: string;
	createdAt?: string;
	created_at?: string;
	updatedAt?: string;
	updated_at?: string;
	/** Template settings. themeId names the meeting template Pocket used, such as it_technical_meeting. */
	settings?: {
		themeId?: string;
		language?: string;
		modelId?: string;
	};
	v2?: {
		summary?: {
			title?: string;
			emoji?: string;
			markdown?: string;
			bulletPoints?: string[];
		};
		actionItems?: {
			version?: string;
			/** Older recordings. */
			actionItems?: Array<ActionItem | null> | null;
			/** Current recordings. */
			actions?: Array<ActionItem | null> | null;
		};
	};
}

export interface Recording {
	created_at?: string;
	duration?: number;
	folder_id?: string;
	id: string;
	language?: string;
	recorded_by?: RecordedBy;
	recording_at?: string;
	speakers?: Record<string, Speaker>;
	state?: string;
	summarizations?: Record<string, SummarizationPackage> | null;
	summarizations_errors?: string[];
	tags?: RecordingTag[];
	title?: string;
	transcript?: Transcript | null;
	transcript_error?: string;
	translation?: Translation;
	translation_error?: string;
	updated_at?: string;
}

export interface Pagination {
	has_more?: boolean;
	limit?: number;
	page?: number;
	total?: number;
	total_pages?: number;
}

export interface ApiEnvelope<T> {
	success?: boolean;
	data?: T | null;
	pagination?: Pagination;
	error?: string;
	error_code?: string;
}

export const API_BASE_URL = "https://public.heypocketai.com/api/v1";

export const PLUGIN_TAG = "heypocket";

export const MANAGED_BLOCK_START = "<!-- heypocket:start -->";
export const MANAGED_BLOCK_END = "<!-- heypocket:end -->";

/** Frontmatter keys this plugin writes. Other keys are left in place. */
export const OWNED_FRONTMATTER_KEYS = [
	"title",
	"date",
	"duration",
	"meeting_type",
	"tags",
	"heypocket_id",
	"heypocket_updated",
	"source",
] as const;

export type OwnedFrontmatterKey = (typeof OWNED_FRONTMATTER_KEYS)[number];
