export {
	API_BASE_URL,
	MANAGED_BLOCK_END,
	MANAGED_BLOCK_START,
	OWNED_FRONTMATTER_KEYS,
	PLUGIN_TAG,
} from "./types";
export type {
	ActionItem,
	ApiEnvelope,
	OwnedFrontmatterKey,
	Pagination,
	RecordedBy,
	Recording,
	RecordingTag,
	Speaker,
	SummarizationPackage,
	Transcript,
	TranscriptSegment,
	Translation,
} from "./types";

export { PocketApiError, PocketClient, defaultSleep, headerValue, retryDelayMs } from "./client";
export type { GetRecordingOptions, HttpRequest, HttpRequester, HttpResponse, ListRecordingsQuery, PocketClientOptions } from "./client";

export {
	allocatePath,
	allocateRenderedPath,
	filenamePatternToTemplate,
	joinVaultPath,
	sanitizeVaultFilePath,
	notePath,
	parseUtcParts,
	renderFilename,
	renderNotePathTemplate,
	sanitizeFilename,
	sanitizePathSegment,
} from "./filename";
export type { FilenameParts, NotePathParts, UtcParts } from "./filename";
export { collectFilesUnder } from "./vault-tree";
export type { VaultTreeNode } from "./vault-tree";

export {
	extractActionItems,
	demoteSummaryHeadings,
	extractSummaryMarkdown,
	mindMapEntryFromRecording,
	extractTranscript,
	formatActionItem,
	isActionItemCompleted,
	mergeTagList,
	pocketTagNames,
	recordingDate,
	recordingTimestamp,
	recordingTitle,
	renderFrontmatter,
	renderManagedBlock,
	renderNewNote,
	selectSummarization,
	templateValues,
	yamlString,
} from "./note";
export type { ActionItemFormatOptions, FrontmatterValues, MindMapEntryOptions, NoteRenderOptions } from "./note";

export {
	PEOPLE_HUB_ROOT,
	formatRawSpeakerLabel,
	parseSpeakerAliases,
	resolveSpeaker,
	resolveTranscriptSpeaker,
	speakerWikilink,
} from "./speakers";
export type { ResolvedSpeaker, SpeakerAlias, TranscriptSpeakerInput } from "./speakers";

export {
	appendDailyNoteLink,
	dailyNoteAlreadyLinked,
	dailyNoteFilePath,
	dailyNoteLinkLine,
	formatDailyNoteName,
	normalizeDailyHeading,
	resolveDailyNoteLocation,
	wikiLabel,
} from "./daily-note";
export type { DailyNoteLocation, DailyNoteLocationInput } from "./daily-note";

export {
	BASES_FILE_NAME,
	DURATION_FORMULA,
	PEOPLE_BASE_FILE_NAME,
	TOPICS_BASE_FILE_NAME,
	renderPeopleBase,
	renderRecordingsBase,
	renderTopicsBase,
	UPDATED_FORMULA,
} from "./bases";

export {
	extractCheckedActionItems,
	extractOpenActionItems,
	renderActionItemsRollup,
	withoutCheckedActionItems,
} from "./action-rollup";
export type { ActionRollupNote } from "./action-rollup";

export { parseTagFilter, recordingMatchesTagFilter } from "./tags";

export { extractChangelogSection } from "./changelog";

export { formatClock, formatStatusBar, formatSyncSummary } from "./status";
export type { SyncStatusKind, SyncSummaryInput } from "./status";

export { connectionFailureMessage, connectionSuccessMessage } from "./connection";
export type { ConnectionProbe } from "./connection";

export {
	DEFAULT_MIND_MAP_FOLDER,
	DEFAULT_MIND_MAP_MAX_RECORDINGS,
	MIND_MAP_CANVAS_FILENAME,
	MIND_MAP_COLORS,
	buildMindMapCanvas,
	cleanMindMapFolder,
	extractMindMapLinks,
	extractMindMapTags,
	extractSpeakerNames,
	extractTopics,
	hubNotePath,
	personHubPath,
	aliasForPerson,
	personProfilePath,
	renderHubBlock,
	hubPropertyLines,
	hubMarkers,
	renderProfileNote,
	refreshHubFile,
	replaceHubBlock,
	mergeFrontmatterProperties,
	isGeneratedOnlyHub,
	splitActionItem,
	actionItemOwners,
	HUB_MANAGED_KEYS,
	PERSON_HUB_START,
	PERSON_HUB_END,
	TOPIC_HUB_START,
	TOPIC_HUB_END,
	hubStem,
	isGenericSpeakerName,
	mergeMindMapEntries,
	mindMapCanvasPath,
	mindMapEntryFromNote,
	planMindMapFiles,
	renderConnectionsSection,
	renderHubNote,
	canonicalTopicName,
	isManagedHubBody,
	serializeMindMapCanvas,
	shouldWriteCanvas,
	summaryTakeaway,
	topicTakeaways,
} from "./mind-map";
export type {
	CanvasDocument,
	CanvasEdge,
	CanvasFileNode,
	CanvasGroupNode,
	CanvasSide,
	CanvasTextNode,
	HubActionItem,
	HubDetails,
	HubRelatedLink,
	HubTimelineItem,
	PersonHubDetails,
	TopicHubDetails,
	MindMapCanvasOptions,
	MindMapEntry,
	MindMapFilePlan,
	MindMapHubKind,
	MindMapHubWrite,
	MindMapLinks,
	MindMapNoteOptions,
} from "./mind-map";

export {
	applyCompletedTasks,
	collectCompletedTasks,
	isOwnedFrontmatterKey,
	managedInner,
	mergeNote,
	noteNeedsWrite,
	readNoteIdentity,
	readTagBlock,
	splitFrontmatter,
} from "./merge";
export type { NoteIdentity } from "./merge";

export {
	NOTE_TEMPLATE_PLACEHOLDERS,
	STARTER_NOTE_TEMPLATE,
	formatDurationLabel,
	hasCustomTemplate,
	renderNoteTemplate,
	stripTemplateFrontmatter,
	templateUsesPlaceholder,
	templateWarnings,
	unknownTemplatePlaceholders,
} from "./template";
export type { NoteTemplatePlaceholder, NoteTemplateValues } from "./template";

export {
	SYNC_DATE_RANGES,
	SYNC_DATE_RANGE_LABELS,
	dateRangeFromLookbackDays,
	filterRecordings,
	isBeforeStartDate,
	isBelowMinimumDuration,
	isIsoCalendarDate,
	isSyncDateRange,
	normalizeSinceDate,
	resolveSyncStartDate,
} from "./filters";
export type { DateRangeSettings, RecordingFilterOptions, RecordingFilterResult, SyncDateRange } from "./filters";

export { lookbackStartDate, needsTranscriptDetail, planSync, selectForFetch } from "./sync";
export { NoteIndex } from "./note-index";
export type { NoteIndexData } from "./note-index";
export type {
	ExistingNote,
	FetchSelection,
	PlannedCreate,
	PlannedDuplicate,
	PlannedSkip,
	PlannedUpdate,
	SyncPlan,
	SyncPlanInput,
} from "./sync";
