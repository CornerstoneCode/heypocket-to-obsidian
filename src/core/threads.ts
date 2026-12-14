/**
 * Threads: the names that recur across meetings, such as a product, a system, a customer, or a
 * named project. Pure text rules with no Obsidian imports.
 *
 * Summary headings come from HeyPocket's meeting templates ("Project Updates", "Agenda Overview"),
 * so they repeat in every meeting and say nothing about it. Threads come from the summary text
 * instead: capitalized names used in the middle of a sentence, CamelCase names, and acronyms.
 * A name becomes a thread only when enough meetings mention it, and a name in most meetings is
 * background rather than a thread.
 */

export const DEFAULT_THREAD_MIN_RECORDINGS = 3;
export const DEFAULT_MAX_THREADS = 15;
/** Days before the newest recording that the overview canvas covers. */
export const DEFAULT_OVERVIEW_DAYS = 90;
/** A name in more than this share of meetings is background, not a thread. */
export const THREAD_MAX_SHARE = 0.6;
/** The share rule needs enough meetings to mean anything. */
export const THREAD_SHARE_MIN_RECORDINGS = 10;
const MAX_TERM_WORDS = 3;
const MAX_TERM_LENGTH = 40;

export interface ThreadRules {
	minRecordings: number;
	maxThreads: number;
	/** Terms that never become threads, compared case-insensitively. */
	ignoreTerms: readonly string[];
}

export const DEFAULT_THREAD_RULES: Readonly<ThreadRules> = {
	minRecordings: DEFAULT_THREAD_MIN_RECORDINGS,
	maxThreads: DEFAULT_MAX_THREADS,
	ignoreTerms: [],
};

/** Function words and sentence openers. They are trimmed from the ends of a name. */
const FUNCTION_WORDS = new Set([
	"a", "an", "the", "and", "or", "but", "nor", "so", "yet", "if", "as", "at", "by", "for", "from", "in", "into", "on",
	"of", "off", "onto", "to", "with", "without", "within", "via", "per", "about", "above", "after", "before", "below",
	"during", "over", "under", "until", "since", "than", "then", "when", "while", "where", "what", "which", "who",
	"whom", "whose", "why", "how", "this", "that", "these", "those", "there", "here", "it", "its", "i", "me", "my",
	"we", "us", "our", "you", "your", "they", "them", "their", "he", "him", "his", "she", "her", "hers", "one",
	"also", "both", "each", "every", "all", "any", "some", "most", "many", "much", "more", "several", "other",
	"another", "such", "no", "not", "yes", "only", "just", "even", "still", "however", "additionally", "finally",
	"meanwhile", "currently", "instead", "once", "because", "although", "though", "overall", "please", "thanks",
	"thank", "okay", "ok", "hi", "hello", "sure", "maybe", "perhaps", "likely", "possibly", "likewise", "otherwise",
	"therefore", "thus", "hence", "besides", "furthermore", "moreover", "regarding", "re", "vs", "etc", "is", "are",
	"was", "were", "be", "been", "will", "would", "can", "could", "should", "may", "might", "must", "do", "does",
	"did", "has", "have", "had", "let", "lets", "being", "around", "across", "through", "toward", "towards",
	"upon", "among", "between", "against", "despite", "unless", "whether", "either", "neither", "whereas",
	"first", "second", "third", "next", "last", "new", "old", "current", "key", "main", "general", "specific",
	"overall", "initial", "final", "early", "late", "same", "different", "own", "few", "less", "least", "better",
	"best", "good", "great", "high", "low", "full", "partial", "quick", "brief", "important", "major", "minor",
]);

/**
 * Generic nouns that are capitalized in headings and labels. A name made only of these words
 * (with function words) is a section label, such as "Project Updates" or "Business Units".
 */
const GENERIC_WORDS = new Set([
	"monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "january", "february", "march",
	"april", "june", "july", "august", "september", "october", "november", "december", "today", "tomorrow",
	"yesterday", "morning", "afternoon", "evening", "tonight", "week", "weekly", "month", "monthly", "year",
	"yearly", "annual", "quarter", "quarterly", "daily", "day", "days", "weekend", "holiday", "holidays",
	"christmas", "thanksgiving", "easter", "eve", "time", "date", "deadline", "timeline", "schedule", "calendar",
	"summary", "overview", "agenda", "discussion", "notes", "note", "update", "updates", "status", "recap",
	"meeting", "meetings", "call", "calls", "session", "sync", "standup", "check", "checkin", "action", "actions",
	"item", "items", "step", "steps", "decision", "decisions", "log", "question", "questions", "answer", "answers",
	"topic", "topics", "point", "points", "takeaway", "takeaways", "highlight", "highlights", "insight", "insights",
	"outcome", "outcomes", "result", "results", "consideration", "considerations", "context", "background",
	"introduction", "intro", "conclusion", "feedback", "review", "reviews", "approval", "approved", "request",
	"requests", "requirement", "requirements", "criteria", "assessment", "evaluation", "information", "info",
	"details", "detail", "overview", "plan", "plans", "planning", "phase", "phases", "stage", "stages", "version",
	"release", "launch", "rollout", "risk", "risks", "issue", "issues", "concern", "concerns", "blocker",
	"blockers", "dependency", "dependencies", "goal", "goals", "objective", "objectives", "priority",
	"priorities", "task", "tasks", "todo", "owner", "owners", "due", "follow", "followup", "project", "projects",
	"program", "team", "teamwork", "group", "department", "business", "unit", "units", "side", "company",
	"organization", "org", "customer", "customers", "client", "clients", "vendor", "vendors", "partner",
	"partners", "user", "users", "people", "person", "staff", "employee", "employees", "member", "members",
	"manager", "managers", "lead", "leads", "director", "directors", "engineer", "engineers", "developer",
	"developers", "admin", "admins", "candidate", "candidates", "interview", "interviews", "interviewer",
	"hiring", "role", "roles", "position", "job", "jobs", "speaker", "participant", "participants", "attendee",
	"attendees", "everyone", "someone", "anyone", "nobody", "data", "system", "systems", "platform",
	"platforms", "product", "products", "service", "services", "tool", "tools", "app", "apps", "application",
	"applications", "server", "servers", "database", "databases", "report", "reports", "reporting", "dashboard",
	"dashboards", "document", "documents", "documentation", "doc", "docs", "file", "files", "email", "emails",
	"message", "messages", "process", "processes", "workflow", "workflows", "integration", "integrations",
	"implementation", "migration", "testing", "test", "tests", "support", "access", "setup", "config",
	"configuration", "environment", "environments", "production", "prod", "staging", "development", "dev",
	"budget", "cost", "costs", "price", "pricing", "revenue", "sales", "marketing", "finance", "legal",
	"security", "compliance", "technical", "technology", "tech", "strategy", "approach", "option", "options",
	"solution", "solutions", "feature", "features", "change", "changes", "work", "working", "progress",
	"performance", "quality", "scope", "estimate", "estimates", "contract", "contracts", "agreement",
	"proposal", "demo", "training", "onboarding", "handoff", "transition", "office", "site", "location",
	"region", "area", "areas", "market", "industry", "north", "south", "east", "west", "central", "global",
	"local", "internal", "external", "public", "private", "open", "closed", "pending", "complete", "completed",
	"done", "ready", "live", "active", "next", "upcoming", "previous", "recent", "ongoing", "remaining",
	"outstanding", "unresolved", "said", "says", "noted", "mentioned", "asked", "agreed", "confirmed",
	"participant", "unknown", "none", "other", "misc", "miscellaneous", "various", "general", "item",
	"yes", "no", "mr", "mrs", "ms", "dr", "sir", "madam", "pocket", "heypocket",
]);

/**
 * Acronyms that are too common to mark a thread. A user can add more through ignore terms.
 */
const GENERIC_ACRONYMS = new Set([
	"ai", "it", "id", "ids", "hr", "ui", "ux", "pm", "am", "qa", "ok", "us", "usa", "uk", "eu", "ceo", "cto", "cfo",
	"coo", "cio", "vp", "svp", "evp", "fyi", "eta", "tbd", "tba", "asap", "eod", "eow", "eoy", "q1", "q2", "q3", "q4",
	"h1", "h2", "fy", "yoy", "mom", "kpi", "okr", "roi", "mvp", "poc", "api", "url", "pdf", "faq", "sql", "csv",
	"json", "xml", "html", "css", "sdk", "cli", "db", "vpn", "sso", "mfa", "2fa", "pr", "ci", "cd", "ip", "os",
	"na", "tv", "av", "nda", "sla", "llm", "ml", "gpu", "cpu", "ram", "saas", "b2b", "b2c", "dm", "pto", "ooo",
	"wfh", "rsvp", "ps", "cc", "bcc", "re", "fw", "fwd", "aka", "eg", "ie", "etc", "vs", "jr", "sr", "phd", "mba",
	"mr", "mrs", "ms", "dr", "st", "tl", "dr", "lol", "omg", "pst", "est", "cst", "mst", "utc", "gmt", "am", "pm",
	"rfp", "rfi", "rfq", "sow", "po", "kpis", "okrs", "apis", "llms", "prs", "uat", "sit", "erp", "crm", "hcm",
	"hris", "devops", "devop", "gl", "ap", "ar", "sme", "qr", "pii", "sop", "sops", "rest", "http", "https",
]);

/** Words after a single name that show it is a person speaking or acting, not a thing. */
const PERSON_VERBS = new Set([
	"said", "says", "mentioned", "asked", "noted", "explained", "suggested", "agreed", "confirmed", "raised",
	"shared", "proposed", "described", "reported", "stated", "emphasized", "emphasised", "highlighted",
	"recommended", "offered", "volunteered", "committed", "wants", "wanted", "thinks", "thought", "feels", "felt",
	"believes", "expressed", "indicated", "clarified", "acknowledged", "expects", "joined", "left", "presented",
	"walked", "introduced", "requested", "promised", "argued", "added", "replied", "responded", "answered",
	"pointed", "told", "warned", "advised", "questioned", "wondered", "recalled", "admitted", "mentions", "asks",
	"notes", "explains", "suggests", "agrees", "confirms", "shares", "proposes", "describes", "reports", "himself",
	"herself", "themselves",
]);

/** Words before a single name that show it is a person, as in "ask Dana about" or "nudge Dana". */
const PERSON_LEADS = new Set([
	"ask", "asked", "asking", "nudge", "nudged", "ping", "pinged", "remind", "reminded", "tell", "told", "thank",
	"thanked", "email", "emailed", "cc", "loop", "looped", "contact", "contacted", "message", "messaged", "call",
	"called", "meet", "met", "invite", "invited", "notify", "notified", "text", "texted", "dm", "according",
]);

/** Words after a possessive name that show it is a person, as in "Dana's team". */
const PERSON_POSSESSIONS = new Set([
	"team", "manager", "boss", "role", "calendar", "office", "input", "approval", "feedback", "side", "direction",
	"help", "availability", "response", "reply", "answer", "email", "message", "question", "concern", "view",
	"perspective", "group", "department", "desk", "schedule", "wife", "husband", "family", "kids", "background",
]);

interface Token {
	text: string;
	start: number;
	end: number;
}

/**
 * Candidate thread names in one recording: capitalized names used mid-sentence, CamelCase names,
 * and acronyms, from the summary text (headings skipped) and acronyms or CamelCase names from the
 * title. Each name appears once, in the form it was first written.
 */
export function extractThreadTerms(title: string, summaryMarkdown: string): string[] {
	return extractThreadCandidates(title, summaryMarkdown).terms;
}

/**
 * Candidate thread names, plus single names that read like a person somewhere in this meeting
 * ("ask Dana about", "Dana said", "Dana's team"). The person hints are pooled across meetings, so a
 * name that acts like a person anywhere never becomes a thread.
 */
export function extractThreadCandidates(
	title: string,
	summaryMarkdown: string,
): { terms: string[]; personHints: string[]; mentions: string[] } {
	const found = new Map<string, string>();
	const opening = new Map<string, string>();
	const personLike = new Set<string>();
	const strongSingles = new Set<string>();
	const add = (term: string) => {
		const key = threadKey(term);
		if (!key || found.has(key)) return;
		found.set(key, term);
	};
	for (const sentence of sentences(plainSummary(summaryMarkdown))) {
		for (const run of capitalizedRuns(sentence)) {
			const term = run.words.join(" ");
			if (!isCandidate(run.words)) continue;
			if (run.words.length === 1) {
				const key = threadKey(term);
				if (run.personHint) personLike.add(key);
				else strongSingles.add(key);
				if (!run.mid && !isDistinctive(term)) {
					if (!opening.has(threadKey(term))) opening.set(threadKey(term), term);
					continue;
				}
			} else if (!run.mid && !run.words.some(isDistinctive)) {
				if (!opening.has(threadKey(term))) opening.set(threadKey(term), term);
				continue;
			}
			add(term);
		}
	}
	for (const run of capitalizedRuns(title)) {
		const term = run.words.join(" ");
		if (!isCandidate(run.words)) continue;
		if (run.words.every(isDistinctive)) add(term);
		// A title such as "HelioSync Weekly Planning" still names HelioSync.
		else for (const word of run.words) if (isDistinctive(word) && isCandidate([word])) add(word);
	}
	// A single word that reads like a person in this meeting, and never like a thing, is not a thread.
	const hints: string[] = [];
	for (const key of personLike) {
		hints.push(key);
		if (strongSingles.has(key)) continue;
		found.delete(key);
		opening.delete(key);
	}
	// Names that open a sentence, such as "Orion is on schedule.", are too noisy to start a thread,
	// but they still link the meeting to a thread that other meetings establish.
	const mentions = [...opening.entries()].filter(([key]) => !found.has(key)).map(([, term]) => term);
	return { terms: [...found.values()], personHints: hints.sort(), mentions };
}

/**
 * One plain sentence from the summary that mentions the term, for a thread timeline.
 * Empty when no sentence names it.
 */
export function threadTakeaway(summaryMarkdown: string, term: string): string {
	const key = threadKey(term);
	if (!key) return "";
	for (const sentence of sentences(plainSummary(summaryMarkdown))) {
		const keys = capitalizedRuns(sentence).map((run) => threadKey(run.words.join(" ")));
		const words = threadKey(sentence);
		if (keys.includes(key) || ` ${words} `.includes(` ${key} `)) return clip(sentence.trim());
	}
	return "";
}

/** Takeaway sentences for every candidate term, keyed by thread key. */
export function threadTakeaways(summaryMarkdown: string, terms: readonly string[]): Record<string, string> {
	const result: Record<string, string> = {};
	for (const term of terms) {
		const line = threadTakeaway(summaryMarkdown, term);
		if (line) result[threadKey(term)] = line;
	}
	return result;
}

/**
 * Lowercase, singular key for a name. "APIs" and "API", "Business Units" and "business unit",
 * and "Acme's" and "Acme" share a key.
 */
export function threadKey(term: string): string {
	return term
		.normalize("NFKC")
		.replace(/['\u2019]s\b/g, "")
		.split(/[^\p{L}\p{N}]+/u)
		.filter((word) => word.length > 0)
		.map((word) => (/^[A-Z0-9]{2,}s$/.test(word) ? word.slice(0, -1) : word).toLowerCase())
		.map(singularize)
		.join(" ");
}

/** Simple English singular form, enough to merge plurals in short names. */
export function singularize(word: string): string {
	if (word.length <= 3) return word;
	if (/(ss|us|is|ous|ics|news|series|species)$/.test(word)) return word;
	if (/[^aeiou]ies$/.test(word) && word.length > 4) return `${word.slice(0, -3)}y`;
	if (/(sses|shes|ches|xes|zzes)$/.test(word)) return word.slice(0, -2);
	if (word.endsWith("s")) return word.slice(0, -1);
	return word;
}

/** Ignore terms from the settings text: one per line or separated by commas. */
export function parseIgnoreTerms(text: string): string[] {
	return text
		.split(/[\n,;]+/)
		.map((term) => term.replace(/\s+/g, " ").trim())
		.filter((term) => term.length > 0);
}

export function normalizeThreadRules(rules: Partial<ThreadRules> | undefined): ThreadRules {
	const min = Number(rules?.minRecordings);
	const max = Number(rules?.maxThreads);
	return {
		minRecordings: Number.isFinite(min) && min >= 1 ? Math.floor(min) : DEFAULT_THREAD_MIN_RECORDINGS,
		maxThreads: Number.isFinite(max) && max >= 1 ? Math.floor(max) : DEFAULT_MAX_THREADS,
		ignoreTerms: [...(rules?.ignoreTerms ?? [])],
	};
}

export interface ThreadSource {
	id: string;
	recordedAt?: string;
	/** Candidate names from extractThreadTerms. */
	topics: readonly string[];
	/** Single names that read like a person in this meeting, from extractThreadCandidates. */
	personHints?: readonly string[];
	/** Meeting title. A name in the titles of two or more meetings is a subject, never background. */
	title?: string;
}

/** A single name is a person when two meetings, or a quarter of the meetings that name it, treat it as one. */
const PERSON_HINT_MEETINGS = 2;
const PERSON_HINT_SHARE = 0.25;
/** Meeting titles that must name a common thread for it to count as a subject rather than background. */
const TITLE_SUBJECT_MEETINGS = 2;

export interface ThreadSelection {
	/** Thread names, most meetings first. */
	ordered: string[];
	/** Every candidate key that belongs to a thread, to the thread name. Includes merged variants. */
	byKey: Map<string, string>;
	/** Thread name, lowercase, to the number of meetings that mention it. */
	counts: Map<string, number>;
}

interface TermStats {
	key: string;
	ids: Set<string>;
	latest: string;
	forms: Map<string, number>;
}

/**
 * Pick the threads for a vault. A name qualifies when at least minRecordings meetings mention it,
 * it is not in more than THREAD_MAX_SHARE of meetings (once there are THREAD_SHARE_MIN_RECORDINGS
 * meetings), it is not a person, and it is not ignored. A longer name that only extends a thread,
 * such as "Atlas Rollout" next to "Atlas", folds into the shorter one. Ties go to the more recent
 * thread, then the name, so the pick never depends on note order.
 */
export function selectThreads(
	sources: readonly ThreadSource[],
	rules: ThreadRules,
	personNames: readonly string[] = [],
): ThreadSelection {
	const ignore = new Set(rules.ignoreTerms.map(threadKey).filter((key) => key.length > 0));
	const personTokens = new Set<string>();
	for (const name of personNames) {
		for (const token of threadKey(name).split(" ")) {
			if (token.length >= 2 && !GENERIC_WORDS.has(token) && !FUNCTION_WORDS.has(token)) personTokens.add(token);
		}
	}
	const stats = new Map<string, TermStats>();
	const hintCounts = new Map<string, number>();
	const seenIds = new Set<string>();
	let total = 0;
	for (const source of sources) {
		const id = source.id.trim();
		if (!id || seenIds.has(id)) continue;
		seenIds.add(id);
		total += 1;
		const date = dayKey(source.recordedAt);
		for (const hint of new Set((source.personHints ?? []).map(threadKey))) {
			if (hint) hintCounts.set(hint, (hintCounts.get(hint) ?? 0) + 1);
		}
		for (const term of source.topics) {
			const key = threadKey(term);
			if (!key) continue;
			const current = stats.get(key) ?? { key, ids: new Set<string>(), latest: "", forms: new Map<string, number>() };
			current.ids.add(id);
			if (date > current.latest) current.latest = date;
			current.forms.set(term, (current.forms.get(term) ?? 0) + 1);
			stats.set(key, current);
		}
	}
	// Meetings named after a name make it a subject: never background, and never a person from a
	// few "Nimbus confirmed" style sentences.
	const titleKeys = sources.map((source) => ` ${threadKey(source.title ?? "")} `).filter((text) => text.trim().length > 0);
	const titleHits = (key: string): number => titleKeys.filter((text) => text.includes(` ${key} `)).length;
	const blocked = (key: string): boolean => {
		if (ignore.has(key)) return true;
		const words = key.split(" ");
		if (words.some((word) => personTokens.has(word))) return true;
		const hints = hintCounts.get(key) ?? 0;
		const mentions = (stats.get(key)?.ids.size ?? 0) + hints;
		const subject = titleHits(key) >= TITLE_SUBJECT_MEETINGS;
		if (!subject && (hints >= PERSON_HINT_MEETINGS || (hints > 0 && hints / mentions >= PERSON_HINT_SHARE))) return true;
		for (const ignored of ignore) {
			if (` ${key} `.includes(` ${ignored} `)) return true;
		}
		return false;
	};
	const shareLimit = total >= THREAD_SHARE_MIN_RECORDINGS ? Math.floor(total * THREAD_MAX_SHARE) : Number.POSITIVE_INFINITY;
	// A name in most meetings is background, such as a company name, unless meetings are named after it.
	const withinShare = (item: TermStats): boolean => item.ids.size <= shareLimit || titleHits(item.key) >= TITLE_SUBJECT_MEETINGS;
	const ranked = [...stats.values()]
		.filter((item) => !blocked(item.key))
		.sort((a, b) => b.ids.size - a.ids.size || a.key.split(" ").length - b.key.split(" ").length || a.key.localeCompare(b.key));

	// Fold a longer name into a shorter name it contains when the shorter one is at least as common.
	const parent = new Map<string, string>();
	for (const item of ranked) {
		if (item.key.split(" ").length < 2) continue;
		for (const other of ranked) {
			if (other === item || other.key.split(" ").length >= item.key.split(" ").length) continue;
			if (other.ids.size < item.ids.size) continue;
			if (!` ${item.key} `.includes(` ${other.key} `)) continue;
			parent.set(item.key, other.key);
			for (const id of item.ids) other.ids.add(id);
			if (item.latest > other.latest) other.latest = item.latest;
			break;
		}
	}

	const qualifying = ranked
		.filter((item) => !parent.has(item.key))
		.filter((item) => item.ids.size >= Math.max(1, rules.minRecordings) && withinShare(item))
		.sort((a, b) => b.ids.size - a.ids.size || b.latest.localeCompare(a.latest) || a.key.localeCompare(b.key))
		.slice(0, Math.max(1, rules.maxThreads));

	const ordered: string[] = [];
	const byKey = new Map<string, string>();
	const counts = new Map<string, number>();
	for (const item of qualifying) {
		const name = displayForm(item.forms);
		ordered.push(name);
		byKey.set(item.key, name);
		counts.set(name.toLowerCase(), item.ids.size);
	}
	for (const [child, root] of parent) {
		let top = root;
		while (parent.has(top)) top = parent.get(top) ?? top;
		const name = byKey.get(top);
		if (name) byKey.set(child, name);
	}
	return { ordered, byKey, counts };
}

/** The threads a recording belongs to, in thread rank order, from its candidate names and sentence-opening mentions. */
export function applyThreadSelection(terms: readonly string[], selection: ThreadSelection): string[] {
	const names = new Set<string>();
	for (const term of terms) {
		const name = selection.byKey.get(threadKey(term));
		if (name) names.add(name);
	}
	return selection.ordered.filter((name) => names.has(name));
}

/** Takeaways keyed by thread name in lowercase, from takeaways keyed by candidate key. */
export function remapThreadTakeaways(
	takeaways: Record<string, string> | undefined,
	selection: ThreadSelection,
): Record<string, string> | undefined {
	if (!takeaways) return undefined;
	const result: Record<string, string> = {};
	for (const [key, line] of Object.entries(takeaways)) {
		const name = selection.byKey.get(threadKey(key));
		if (name && !(name.toLowerCase() in result)) result[name.toLowerCase()] = line;
	}
	return Object.keys(result).length > 0 ? result : undefined;
}

function displayForm(forms: Map<string, number>): string {
	return [...forms.entries()].sort((a, b) => b[1] - a[1] || caseScore(b[0]) - caseScore(a[0]) || a[0].localeCompare(b[0]))[0]?.[0] ?? "";
}

function caseScore(value: string): number {
	// Capitalized words first, then the form with more capitals, so API Performance beats Api Performance.
	const capitalized = value.split(" ").every((word) => /^\p{Lu}/u.test(word)) ? 1000 : 0;
	return capitalized + (value.match(/\p{Lu}/gu)?.length ?? 0);
}

function dayKey(value: string | undefined): string {
	return /^(\d{4}-\d{2}-\d{2})/.exec(value?.trim() ?? "")?.[1] ?? "";
}

function clip(text: string): string {
	if (text.length <= 200) return text;
	const cut = text.slice(0, 200);
	const space = cut.lastIndexOf(" ");
	return `${(space > 60 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}...`;
}

/** Summary text without headings, code, links, or emphasis. Bullet items start new lines. */
function plainSummary(markdown: string): string {
	const kept: string[] = [];
	let fence = false;
	for (const line of markdown.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (/^(?:`{3}|~~~)/.test(trimmed)) {
			fence = !fence;
			continue;
		}
		if (fence || /^#{1,6}\s/.test(trimmed) || /^<!--/.test(trimmed)) continue;
		kept.push(
			trimmed
				.replace(/^>\s*/, "")
				.replace(/^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "")
				.replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
				.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
				.replace(/\[\[([^\]]+)\]\]/g, "$1")
				.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
				.replace(/https?:\/\/\S+/g, " ")
				.replace(/`[^`]*`/g, " ")
				.replace(/[*_]/g, ""),
		);
	}
	return kept.join("\n");
}

function sentences(text: string): string[] {
	return text
		.replace(/([.!?])\s+(?=\S)/g, "$1\n")
		.split(/\n+/)
		.map((sentence) => sentence.trim())
		.filter((sentence) => sentence.length > 0);
}

interface Run {
	words: string[];
	/** True when the name is not the first word of the sentence or of a "Label:" prefix. */
	mid: boolean;
	/** True when the words around a single name show it is a person. */
	personHint: boolean;
}

const WORD = /[\p{L}\p{N}](?:[\p{L}\p{N}&']*[\p{L}\p{N}])?/gu;

/** Runs of capitalized words. Words joined only by spaces stay together, up to MAX_TERM_WORDS. */
function capitalizedRuns(sentence: string): Run[] {
	const tokens: Token[] = [];
	for (const match of sentence.matchAll(WORD)) {
		const index = match.index ?? 0;
		tokens.push({ text: match[0], start: index, end: index + match[0].length });
	}
	const runs: Run[] = [];
	let index = 0;
	while (index < tokens.length) {
		const token = tokens[index];
		if (!token || !isCapitalized(token.text)) {
			index += 1;
			continue;
		}
		const group: Token[] = [token];
		let next = index + 1;
		while (next < tokens.length) {
			const candidate = tokens[next];
			const previous = group[group.length - 1];
			if (!candidate || !previous || !isCapitalized(candidate.text)) break;
			if (sentence.slice(previous.end, candidate.start) !== " ") break;
			group.push(candidate);
			next += 1;
		}
		// Trim function words and generic openers from both ends.
		let from = 0;
		let to = group.length;
		while (from < to && FUNCTION_WORDS.has((group[from]?.text ?? "").toLowerCase())) from += 1;
		while (to > from && FUNCTION_WORDS.has((group[to - 1]?.text ?? "").toLowerCase())) to -= 1;
		const kept = group.slice(from, to);
		if (kept.length > 0 && kept.length <= MAX_TERM_WORDS) {
			const first = kept[0];
			const firstIndex = tokens.indexOf(first as Token);
			const before = sentence.slice(0, first?.start ?? 0);
			const atStart = firstIndex === 0 || /:\s*$/.test(before) || /^[\s"'(]*$/.test(before);
			const last = kept[kept.length - 1];
			const lastIndex = tokens.indexOf(last as Token);
			const after = (tokens[lastIndex + 1]?.text ?? "").toLowerCase();
			const lead = (tokens[firstIndex - 1]?.text ?? "").toLowerCase();
			const possessive = /['\u2019]s$/.test(last?.text ?? "");
			const followedByColon = /^\s*:/.test(sentence.slice(last?.end ?? 0));
			runs.push({
				words: kept.map((item) => item.text.replace(/['\u2019]s$/, "")),
				mid: !atStart || followedByColon,
				personHint:
					kept.length === 1 &&
					!isDistinctive(kept[0]?.text ?? "") &&
					(PERSON_VERBS.has(after) ||
						PERSON_LEADS.has(lead) ||
						(possessive && PERSON_POSSESSIONS.has((tokens[lastIndex + 1]?.text ?? "").toLowerCase()))),
			});
		}
		index = next;
	}
	return runs;
}

function isCapitalized(word: string): boolean {
	return /^\p{Lu}/u.test(word) || (/^\p{Ll}+\p{Lu}/u.test(word) && /\p{Lu}/u.test(word.slice(1)));
}

/** Acronyms, CamelCase names, and names with digits stand out even at the start of a sentence. */
function isDistinctive(word: string): boolean {
	if (/^\p{Lu}[\p{Lu}\p{N}&]{1,6}s?$/u.test(word) && /\p{Lu}.*\p{Lu}/u.test(word)) return true;
	if (/^\p{Ll}+\p{Lu}/u.test(word)) return true;
	if (/^\p{Lu}\p{Ll}+\p{Lu}/u.test(word)) return true;
	return /\p{L}/u.test(word) && /\p{N}/u.test(word) && word.length >= 3;
}

function isCandidate(words: readonly string[]): boolean {
	const term = words.join(" ");
	if (term.length > MAX_TERM_LENGTH) return false;
	const lower = words.map((word) => word.toLowerCase());
	if (words.length === 1) {
		const word = words[0] ?? "";
		const key = singularize(word.toLowerCase());
		if (GENERIC_ACRONYMS.has(word.toLowerCase()) || GENERIC_ACRONYMS.has(key)) return false;
		if (word.length < 3 && !isDistinctive(word)) return false;
		if (/^\p{N}+$/u.test(word)) return false;
	}
	if (lower.every((word) => GENERIC_WORDS.has(word) || GENERIC_WORDS.has(singularize(word)) || FUNCTION_WORDS.has(word) || GENERIC_ACRONYMS.has(word))) return false;
	return /\p{L}/u.test(term);
}
