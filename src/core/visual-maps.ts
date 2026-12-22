import type { Detection } from "./structured";
import { hubPath } from "./structured";
import type { MeetingRecord } from "./structured-hubs";
import { resolveSpeaker, type SpeakerAlias } from "./speakers";

/**
 * Native Obsidian JSON Canvas generators for the 1.6.0 visual workspace:
 * - HeyPocket Relationship Map.canvas (colored group containers + honest labeled edges)
 * - HeyPocket Overview Tree.canvas (top-down curved-edge hierarchy)
 *
 * Pure functions with zero Obsidian runtime dependency so every layout is deterministic and tested.
 */

export const RELATIONSHIP_MAP_FILE_NAME = "HeyPocket Relationship Map.canvas";
export const OVERVIEW_TREE_FILE_NAME = "HeyPocket Overview Tree.canvas";

export const MAX_MAP_PROJECTS = 6;
export const MAX_MAP_PEOPLE = 8;
export const MAX_MAP_SERIES = 6;

export interface CanvasNode {
	id: string;
	type: "text" | "group";
	x: number;
	y: number;
	width: number;
	height: number;
	color?: string;
	label?: string;
	text?: string;
}

export interface CanvasEdge {
	id: string;
	fromNode: string;
	fromSide: "top" | "right" | "bottom" | "left";
	toNode: string;
	toSide: "top" | "right" | "bottom" | "left";
	fromEnd: "none" | "arrow";
	toEnd: "none" | "arrow";
	color?: string;
	label?: string;
}

export interface CanvasDocument {
	nodes: CanvasNode[];
	edges: CanvasEdge[];
}

export interface VisualMapInput {
	root: string;
	meetings: readonly MeetingRecord[];
	detection: Detection;
	aliases: readonly SpeakerAlias[];
	ownerName: string;
	maxProjects?: number;
	maxPeople?: number;
	maxSeries?: number;
}

interface ThreadSummary {
	kind: "project" | "series";
	name: string;
	path: string;
	count: number;
	latestDate: string;
	latestWhen: string;
	latestPath: string;
	latestTitle: string;
	openItems: number;
	decisions: number;
	/** Named attendees sorted by count desc, excluding owner. */
	peopleCounts: Map<string, number>;
	topPeople: string[];
	/** Inferred rhythm/kind label from actual meeting titles/dates (never fabricated). */
	kindLabel: string;
}

interface PersonSummary {
	name: string;
	path: string;
	count: number;
	latestWhen: string;
	openItemsOwned: number;
	/** Threads this person appears in, sorted by shared meeting count desc. */
	threads: { name: string; path: string; kind: "project" | "series"; count: number }[];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatShortDate(isoDate: string): string {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
	if (!match) return isoDate;
	const month = MONTHS[Number(match[2]) - 1];
	const day = Number(match[3]);
	return month && Number.isFinite(day) ? `${month} ${day}` : isoDate;
}

function plural(n: number, singular: string, pluralWord = `${singular}s`): string {
	return `${n} ${n === 1 ? singular : pluralWord}`;
}

function cleanLabel(text: string): string {
	return text.replace(/[[\]|]/g, " ").replace(/\s+/g, " ").trim();
}

function canvasLink(path: string, label: string): string {
	return `[[${path}|${cleanLabel(label)}]]`;
}

function safeId(prefix: string, name: string): string {
	const slug = name.replace(/[^A-Za-z0-9]+/g, "").slice(0, 32) || "item";
	return `${prefix}-${slug}`;
}

function firstName(fullName: string): string {
	return fullName.trim().split(/\s+/)[0] ?? fullName;
}

function personHubPath(root: string, name: string, aliases: readonly SpeakerAlias[]): string {
	const resolved = resolveSpeaker(name, aliases);
	if (resolved.aliased) return resolved.linkPath.toLowerCase().endsWith(".md") ? resolved.linkPath : `${resolved.linkPath}.md`;
	return hubPath(root, "person", name);
}

function seriesKindLabel(name: string): string {
	const lower = name.toLowerCase();
	if (/\bdaily\b|\bstand[\s-]?up\b/.test(lower)) return "Daily series";
	if (/(^|[^\d])1\s*(?::|-|x|on|and)\s*1(?!\d)|\bone[\s-]on[\s-]one\b/.test(lower)) return "1:1 series";
	if (/\bweekly\b/.test(lower)) return "Weekly series";
	return "Recurring series";
}

function edgeUnitLabel(thread: ThreadSummary, count: number): string {
	const lower = thread.name.toLowerCase();
	if (thread.kind === "series") {
		if (/\bstand[\s-]?up\b/.test(lower)) return plural(count, "standup");
		if (/(^|[^\d])1\s*(?::|-|x|on|and)\s*1(?!\d)|\bone[\s-]on[\s-]one\b/.test(lower)) return plural(count, "1:1");
	}
	return plural(count, "meeting");
}

function buildSummaries(input: VisualMapInput): {
	projects: ThreadSummary[];
	series: ThreadSummary[];
	people: PersonSummary[];
	dateRange: string;
} {
	const owner = input.ownerName.trim().toLowerCase();
	const projectNames = new Set([...input.detection.projectsById.values()].flat());
	const seriesNames = new Set(input.detection.seriesById.values());

	const threadMap = new Map<string, { kind: "project" | "series"; name: string; meetings: MeetingRecord[] }>();
	const addThread = (kind: "project" | "series", name: string, meeting: MeetingRecord) => {
		const key = `${kind}:${name}`;
		const entry = threadMap.get(key) ?? { kind, name, meetings: [] };
		entry.meetings.push(meeting);
		threadMap.set(key, entry);
	};

	const personMeetings = new Map<string, MeetingRecord[]>();
	const dates: string[] = [];

	for (const meeting of input.meetings) {
		if (meeting.date) dates.push(meeting.date);
		if (meeting.series && seriesNames.has(meeting.series)) addThread("series", meeting.series, meeting);
		for (const project of meeting.projects) {
			if (projectNames.has(project)) addThread("project", project, meeting);
		}
		for (const attendee of meeting.attendees) {
			if (!input.detection.people.has(attendee) || attendee.toLowerCase() === owner) continue;
			const list = personMeetings.get(attendee) ?? [];
			list.push(meeting);
			personMeetings.set(attendee, list);
		}
	}

	const toThreadSummary = (entry: { kind: "project" | "series"; name: string; meetings: MeetingRecord[] }): ThreadSummary => {
		const sorted = [...entry.meetings].sort((a, b) => b.when.localeCompare(a.when) || a.path.localeCompare(b.path));
		const latest = sorted[0]!;
		const peopleCounts = new Map<string, number>();
		let openItems = 0;
		let decisions = 0;
		for (const m of sorted) {
			for (const t of m.tasks) if (!t.done && t.label) openItems += 1;
			decisions += m.decisions.length;
			for (const p of new Set(m.attendees)) {
				if (p.toLowerCase() === owner) continue;
				peopleCounts.set(p, (peopleCounts.get(p) ?? 0) + 1);
			}
		}
		const topPeople = [...peopleCounts.entries()]
			.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
			.map(([name]) => name);
		return {
			kind: entry.kind,
			name: entry.name,
			path: hubPath(input.root, entry.kind, entry.name),
			count: sorted.length,
			latestDate: latest.date,
			latestWhen: latest.when,
			latestPath: latest.path,
			latestTitle: latest.title,
			openItems,
			decisions,
			peopleCounts,
			topPeople,
			kindLabel: entry.kind === "project" ? "Project" : seriesKindLabel(entry.name),
		};
	};

	const allThreads = [...threadMap.values()].map(toThreadSummary);
	const rankThreads = (a: ThreadSummary, b: ThreadSummary) =>
		b.count - a.count || b.latestWhen.localeCompare(a.latestWhen) || a.name.localeCompare(b.name);

	const maxProjects = input.maxProjects ?? MAX_MAP_PROJECTS;
	const maxSeries = input.maxSeries ?? MAX_MAP_SERIES;
	const maxPeople = input.maxPeople ?? MAX_MAP_PEOPLE;

	const projects = allThreads.filter((t) => t.kind === "project").sort(rankThreads).slice(0, maxProjects);
	const series = allThreads.filter((t) => t.kind === "series").sort(rankThreads).slice(0, maxSeries);
	const selectedThreads = [...projects, ...series];

	const people: PersonSummary[] = [...personMeetings.entries()]
		.map(([name, meetings]) => {
			const sorted = [...meetings].sort((a, b) => b.when.localeCompare(a.when) || a.path.localeCompare(b.path));
			const lower = name.toLowerCase();
			let openItemsOwned = 0;
			for (const m of sorted) {
				for (const t of m.tasks) if (!t.done && t.owner.toLowerCase() === lower) openItemsOwned += 1;
			}
			const threads = selectedThreads
				.map((t) => ({ name: t.name, path: t.path, kind: t.kind, count: t.peopleCounts.get(name) ?? 0 }))
				.filter((t) => t.count > 0)
				.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
			return {
				name,
				path: personHubPath(input.root, name, input.aliases),
				count: sorted.length,
				latestWhen: sorted[0]?.when ?? "",
				openItemsOwned,
				threads,
			};
		})
		.sort((a, b) => b.count - a.count || b.latestWhen.localeCompare(a.latestWhen) || a.name.localeCompare(b.name))
		.slice(0, maxPeople);

	dates.sort();
	const dateRange =
		dates.length === 0
			? ""
			: dates[0] === dates[dates.length - 1]
				? formatShortDate(dates[0]!)
				: `${formatShortDate(dates[0]!)} to ${formatShortDate(dates[dates.length - 1]!)}`;

	return { projects, series, people, dateRange };
}

/** Order projects greedily so adjacent projects share key people when possible. */
function orderForBridges(projects: readonly ThreadSummary[], keyPeopleSet: ReadonlySet<string>): ThreadSummary[] {
	if (projects.length <= 2) return [...projects].sort((a, b) => a.name.localeCompare(b.name));
	const remaining = [...projects].sort((a, b) => a.name.localeCompare(b.name));
	const ordered: ThreadSummary[] = [remaining.shift()!];
	const sharedCount = (a: ThreadSummary, b: ThreadSummary): number => {
		let count = 0;
		for (const p of a.peopleCounts.keys()) {
			if (keyPeopleSet.has(p) && b.peopleCounts.has(p)) count += 1;
		}
		return count;
	};
	while (remaining.length > 0) {
		const last = ordered[ordered.length - 1]!;
		let bestIdx = 0;
		let bestScore = -1;
		for (let i = 0; i < remaining.length; i++) {
			const score = sharedCount(last, remaining[i]!);
			if (score > bestScore) {
				bestScore = score;
				bestIdx = i;
			}
		}
		ordered.push(remaining.splice(bestIdx, 1)[0]!);
	}
	return ordered;
}

function formatThreadCard(thread: ThreadSummary, includeLatestLine: boolean): string {
	const lines: string[] = [`### ${canvasLink(thread.path, thread.name)}`];
	const subtitle = thread.latestDate
		? `${thread.kindLabel} · latest ${formatShortDate(thread.latestDate)}`
		: thread.kindLabel;
	lines.push(subtitle);
	if (includeLatestLine && thread.latestPath) {
		lines.push(`Latest: ${canvasLink(thread.latestPath, thread.latestTitle)}`);
	}
	const stats: string[] = [plural(thread.count, "transcript")];
	if (thread.openItems > 0) stats.push(plural(thread.openItems, "open item"));
	if (thread.decisions > 0) stats.push(plural(thread.decisions, "decision"));
	lines.push(stats.join(" · "));
	if (thread.topPeople.length > 0) {
		lines.push(`With ${thread.topPeople.slice(0, 4).map(firstName).join(", ")}`);
	}
	return lines.join("\n");
}

function formatPersonCard(person: PersonSummary): string {
	const lines: string[] = [
		`### ${canvasLink(person.path, person.name)}`,
		`${plural(person.count, "transcript")} · ${plural(person.threads.length, "thread")}`,
	];
	if (person.openItemsOwned > 0) {
		lines.push(`${plural(person.openItemsOwned, "open item")} owned`);
	}
	return lines.join("\n");
}

function distributePositions(count: number, cardWidth: number, totalWidth: number, padX: number): number[] {
	if (count <= 0) return [];
	if (count === 1) return [Math.round((totalWidth - cardWidth) / 2)];
	const inner = totalWidth - 2 * padX - count * cardWidth;
	const gap = Math.max(24, Math.floor(inner / (count - 1)));
	const used = count * cardWidth + (count - 1) * gap;
	const start = Math.round((totalWidth - used) / 2);
	return Array.from({ length: count }, (_, i) => start + i * (cardWidth + gap));
}

function buildEmptyCanvas(title: string, meetingCount: number): CanvasDocument {
	return {
		nodes: [
			{
				id: "empty-workspace",
				type: "text",
				text: `# ${title}\n${plural(meetingCount, "transcript")} synced.\nProjects, recurring series, and key people appear here once recurring meetings or speakers are detected.`,
				x: 0,
				y: 0,
				width: 560,
				height: 160,
				color: "5",
			},
		],
		edges: [],
	};
}

/**
 * Colored group containers (Projects and Customers in green, Key People in purple, Recurring Series in yellow),
 * horizontal shared-people bridge labels, and directional arrows with honest meeting counts.
 */
export function buildRelationshipMapCanvas(input: VisualMapInput): CanvasDocument {
	const { projects: rawProjects, series, people } = buildSummaries(input);
	if (rawProjects.length === 0 && people.length === 0 && series.length === 0) {
		return buildEmptyCanvas("HeyPocket Relationship Map", input.meetings.length);
	}

	const keyPeopleSet = new Set(people.map((p) => p.name));
	const projects = orderForBridges(rawProjects, keyPeopleSet);

	const PROJ_W = 420;
	const PROJ_H = 230;
	const PROJ_GAP = 240;
	const PPL_W = 280;
	const PPL_H = 160;
	const PPL_GAP = 40;
	const SER_W = 400;
	const SER_H = 230;
	const SER_GAP = 80;
	const PAD_X = 40;

	const projRowWidth = projects.length > 0 ? PAD_X * 2 + projects.length * PROJ_W + (projects.length - 1) * PROJ_GAP : 0;
	const pplRowWidth = people.length > 0 ? PAD_X * 2 + people.length * PPL_W + (people.length - 1) * PPL_GAP : 0;
	const serRowWidth = series.length > 0 ? PAD_X * 2 + series.length * SER_W + (series.length - 1) * SER_GAP : 0;
	const boardWidth = Math.max(960, projRowWidth, pplRowWidth, serRowWidth);

	const nodes: CanvasNode[] = [];
	const edges: CanvasEdge[] = [];
	let currentY = 40;
	const BAND_GAP = 270;

	// Track node IDs and x-centers for ordering people and drawing edges cleanly.
	const projectNodes = new Map<string, { id: string; centerX: number; thread: ThreadSummary }>();
	const seriesNodes = new Map<string, { id: string; centerX: number; thread: ThreadSummary }>();

	// 1. Projects and Customers band
	let projY = currentY;
	if (projects.length > 0) {
		nodes.push({
			id: "g-proj",
			type: "group",
			label: "PROJECTS AND CUSTOMERS",
			x: 0,
			y: projY,
			width: boardWidth,
			height: 310,
			color: "4",
		});
		const xs = distributePositions(projects.length, PROJ_W, boardWidth, PAD_X);
		projects.forEach((proj, idx) => {
			const id = safeId("proj", proj.name);
			const x = xs[idx]!;
			nodes.push({
				id,
				type: "text",
				text: formatThreadCard(proj, true),
				x,
				y: projY + 55,
				width: PROJ_W,
				height: PROJ_H,
				color: "4",
			});
			projectNodes.set(proj.name, { id, centerX: x + PROJ_W / 2, thread: proj });
		});

		// Horizontal bridge edges between adjacent projects sharing key people
		for (let i = 0; i < projects.length - 1; i++) {
			const left = projects[i]!;
			const right = projects[i + 1]!;
			const shared = left.topPeople.filter((p) => keyPeopleSet.has(p) && right.peopleCounts.has(p));
			if (shared.length === 0) continue;
			const label = shared.slice(0, 3).map(firstName).join(", ");
			edges.push({
				id: `bridge-${i}`,
				fromNode: projectNodes.get(left.name)!.id,
				fromSide: "right",
				toNode: projectNodes.get(right.name)!.id,
				toSide: "left",
				fromEnd: "none",
				toEnd: "none",
				label,
				color: "#9aa4b2",
			});
		}
		currentY = projY + 310 + BAND_GAP;
	}

	// Precompute series positions so people barycenter can consider both projects and series.
	const seriesXs = distributePositions(series.length, SER_W, boardWidth, PAD_X);
	const pplBandY = currentY;
	const serBandY = people.length > 0 ? pplBandY + 250 + BAND_GAP : currentY;

	// 2. Key People band (ordered by barycenter of connected projects & series to minimize crossings)
	const personNodes = new Map<string, { id: string; centerX: number }>();
	if (people.length > 0) {
		const seriesCenterByName = new Map<string, number>();
		series.forEach((s, idx) => seriesCenterByName.set(s.name, seriesXs[idx]! + SER_W / 2));

		const orderedPeople = [...people].sort((a, b) => {
			const bary = (person: PersonSummary): number => {
				const xs: number[] = [];
				for (const t of person.threads) {
					const px = projectNodes.get(t.name)?.centerX;
					if (px !== undefined) xs.push(px);
					const sx = seriesCenterByName.get(t.name);
					if (sx !== undefined) xs.push(sx);
				}
				return xs.length > 0 ? xs.reduce((sum, v) => sum + v, 0) / xs.length : boardWidth / 2;
			};
			return bary(a) - bary(b) || a.name.localeCompare(b.name);
		});

		nodes.push({
			id: "g-ppl",
			type: "group",
			label: "KEY PEOPLE",
			x: 0,
			y: pplBandY,
			width: boardWidth,
			height: 250,
			color: "6",
		});
		const xs = distributePositions(orderedPeople.length, PPL_W, boardWidth, PAD_X);
		orderedPeople.forEach((person, idx) => {
			const id = safeId("ppl", person.name);
			nodes.push({
				id,
				type: "text",
				text: formatPersonCard(person),
				x: xs[idx]!,
				y: pplBandY + 55,
				width: PPL_W,
				height: PPL_H,
				color: "6",
			});
			personNodes.set(person.name, { id, centerX: xs[idx]! + PPL_W / 2 });
		});
	}

	// 3. Recurring Series band. Each series is tied to the key person it shares the most meetings
	// with, and sits under that person, so the arrows down from Key People run straight and their
	// labels do not cross. Ties go to the person with fewer series already, which spreads them out.
	const seriesPerson = new Map<string, string>();
	{
		const load = new Map<string, number>();
		const byCount = [...series].sort((x, y) => y.count - x.count || x.name.localeCompare(y.name));
		for (const s of byCount) {
			const linked = s.topPeople.filter((p) => personNodes.has(p));
			if (linked.length === 0) continue;
			const best = [...linked].sort(
				(x, y) =>
					(s.peopleCounts.get(y) ?? 0) - (s.peopleCounts.get(x) ?? 0) ||
					(load.get(x) ?? 0) - (load.get(y) ?? 0) ||
					x.localeCompare(y),
			)[0]!;
			seriesPerson.set(s.name, best);
			load.set(best, (load.get(best) ?? 0) + 1);
		}
	}
	const anchorOf = (s: ThreadSummary): number => {
		const person = seriesPerson.get(s.name);
		return person ? personNodes.get(person)!.centerX : boardWidth / 2;
	};
	const orderedSeries =
		personNodes.size > 0
			? [...series].sort((x, y) => anchorOf(x) - anchorOf(y) || y.count - x.count || x.name.localeCompare(y.name))
			: series;
	// Start each card centered on its person, then separate cards left to right and right to left
	// so neighbours keep at least SER_GAP between them and everything stays inside the board.
	const orderedSeriesXs = (() => {
		if (orderedSeries.length === 0) return [] as number[];
		if (personNodes.size === 0) return distributePositions(orderedSeries.length, SER_W, boardWidth, PAD_X);
		const gap = SER_GAP / 2;
		const xs = orderedSeries.map((s) => anchorOf(s) - SER_W / 2);
		for (let i = 1; i < xs.length; i++) xs[i] = Math.max(xs[i]!, xs[i - 1]! + SER_W + gap);
		const rightLimit = boardWidth - PAD_X - SER_W;
		if (xs[xs.length - 1]! > rightLimit) xs[xs.length - 1] = rightLimit;
		for (let i = xs.length - 2; i >= 0; i--) xs[i] = Math.min(xs[i]!, xs[i + 1]! - SER_W - gap);
		if (xs[0]! < PAD_X) {
			const shift = PAD_X - xs[0]!;
			for (let i = 0; i < xs.length; i++) xs[i] = xs[i]! + shift;
		}
		return xs.map((x) => Math.round(x));
	})();
	if (orderedSeries.length > 0) {
		nodes.push({
			id: "g-ser",
			type: "group",
			label: "RECURRING SERIES",
			x: 0,
			y: serBandY,
			width: boardWidth,
			height: 310,
			color: "3",
		});
		orderedSeries.forEach((s, idx) => {
			const id = safeId("ser", s.name);
			const x = orderedSeriesXs[idx]!;
			nodes.push({
				id,
				type: "text",
				text: formatThreadCard(s, true),
				x,
				y: serBandY + 55,
				width: SER_W,
				height: SER_H,
				color: "3",
			});
			seriesNodes.set(s.name, { id, centerX: x + SER_W / 2, thread: s });
		});
	}

	// 4. Directional edges from Key People to Projects (upward) and Series (downward).
	// Pick one primary key person per thread, preferring unused people closest horizontally to the target card
	// so arrows stay short, untangled, and their labels never collide.
	if (people.length > 0) {
		const pickBestPerson = (candidates: string[], targetX: number, used: Set<string>): string | undefined => {
			if (candidates.length === 0) return undefined;
			const pool = candidates.filter((p) => !used.has(p));
			const list = pool.length > 0 ? pool : candidates;
			return [...list].sort(
				(a, b) =>
					Math.abs(personNodes.get(a)!.centerX - targetX) - Math.abs(personNodes.get(b)!.centerX - targetX) ||
					a.localeCompare(b),
			)[0];
		};

		const usedUp = new Set<string>();
		let edgeIdx = 1;
		for (const proj of projects) {
			const node = projectNodes.get(proj.name)!;
			const candidates = proj.topPeople.filter((p) => personNodes.has(p));
			const chosen = pickBestPerson(candidates, node.centerX, usedUp);
			if (!chosen) continue;
			usedUp.add(chosen);
			const count = proj.peopleCounts.get(chosen) ?? 1;
			edges.push({
				id: `ep-${edgeIdx++}`,
				fromNode: personNodes.get(chosen)!.id,
				fromSide: "top",
				toNode: node.id,
				toSide: "bottom",
				fromEnd: "none",
				toEnd: "arrow",
				label: edgeUnitLabel(proj, count),
				color: "6",
			});
		}

		for (const s of series) {
			const node = seriesNodes.get(s.name)!;
			const chosen = seriesPerson.get(s.name);
			if (!chosen) continue;
			const count = s.peopleCounts.get(chosen) ?? 1;
			edges.push({
				id: `es-${edgeIdx++}`,
				fromNode: personNodes.get(chosen)!.id,
				fromSide: "bottom",
				toNode: node.id,
				toSide: "top",
				fromEnd: "none",
				toEnd: "arrow",
				label: edgeUnitLabel(s, count),
				color: "6",
			});
		}
	}

	return { nodes, edges };
}

export function renderRelationshipMapCanvas(input: VisualMapInput): string {
	return JSON.stringify(buildRelationshipMapCanvas(input), null, "	") + "\n";
}

function formatTreeThreadCard(thread: ThreadSummary): string {
	const lines: string[] = [
		`### ${canvasLink(thread.path, thread.name)}`,
		thread.latestDate
			? `${plural(thread.count, "transcript")} · latest ${formatShortDate(thread.latestDate)}`
			: plural(thread.count, "transcript"),
	];
	const stats: string[] = [];
	if (thread.openItems > 0) stats.push(plural(thread.openItems, "open item"));
	if (thread.decisions > 0) stats.push(plural(thread.decisions, "decision"));
	if (stats.length > 0) lines.push(stats.join(" · "));
	if (thread.topPeople.length > 0) {
		lines.push(`With ${thread.topPeople.slice(0, 4).map(firstName).join(", ")}`);
	}
	if (thread.latestPath) {
		lines.push(`**Latest:** ${canvasLink(thread.latestPath, thread.latestTitle)}`);
	}
	return lines.join("\n");
}

function formatTreePersonCard(person: PersonSummary): string {
	const lines: string[] = [`### ${canvasLink(person.path, person.name)}`];
	const stat = person.openItemsOwned > 0
		? `${plural(person.count, "transcript")} · ${plural(person.openItemsOwned, "open item")}`
		: plural(person.count, "transcript");
	lines.push(stat);
	if (person.threads.length > 0) {
		const top = person.threads
			.filter((t) => !/\bdaily\b|\bstand[\s-]?up\b/i.test(t.name))
			.concat(person.threads.filter((t) => /\bdaily\b|\bstand[\s-]?up\b/i.test(t.name)))
			.slice(0, 2);
		lines.push(`**Threads:** ${top.map((t) => canvasLink(t.path, t.name)).join(", ")}`);
	}
	return lines.join("\n");
}

/**
 * Top-down curved-edge hierarchical overview tree matching the approved tree layout:
 * Root -> 3 colored branches (Projects and customers, Key people, Recurring series) -> indented leaf cards.
 */
export function buildOverviewTreeCanvas(input: VisualMapInput): CanvasDocument {
	const { projects, series, people, dateRange } = buildSummaries(input);
	if (projects.length === 0 && people.length === 0 && series.length === 0) {
		return buildEmptyCanvas("HeyPocket Workspace", input.meetings.length);
	}

	const INDENT = 120;
	const THREAD_W = 460;
	const THREAD_H = 200;
	const PERSON_W = 440;
	const PERSON_H = 140;
	const CARD_GAP_Y = 22;
	const BRANCH_GAP_X = 110;
	const Y_BRANCH = 220;
	const Y_LEAVES = 420;
	const BRANCH_H = 110;

	type BranchSpec =
		| { id: string; label: string; color: string; kind: "thread"; items: ThreadSummary[] }
		| { id: string; label: string; color: string; kind: "person"; items: PersonSummary[] };

	const branches: BranchSpec[] = [];
	if (projects.length > 0) {
		branches.push({ id: "proj", label: "Projects and customers", color: "4", kind: "thread", items: projects });
	}
	if (people.length > 0) {
		branches.push({ id: "ppl", label: "Key people", color: "6", kind: "person", items: people });
	}
	if (series.length > 0) {
		branches.push({ id: "ser", label: "Recurring series", color: "3", kind: "thread", items: series });
	}

	const nodes: CanvasNode[] = [];
	const edges: CanvasEdge[] = [];
	let x = 0;

	for (const branch of branches) {
		const cardW = branch.kind === "thread" ? THREAD_W : PERSON_W;
		const cardH = branch.kind === "thread" ? THREAD_H : PERSON_H;
		const headerW = cardW + INDENT;
		const branchId = `b-${branch.id}`;
		let y = Y_LEAVES;

		if (branch.kind === "thread") {
			for (const item of branch.items) {
				const nid = safeId(branch.id, item.name);
				nodes.push({
					id: nid,
					type: "text",
					text: formatTreeThreadCard(item),
					x: x + INDENT,
					y,
					width: cardW,
					height: cardH,
					color: branch.color,
				});
				edges.push({
					id: `e-${nid}`,
					fromNode: branchId,
					fromSide: "left",
					toNode: nid,
					toSide: "left",
					fromEnd: "none",
					toEnd: "none",
					color: branch.color,
				});
				y += cardH + CARD_GAP_Y;
			}
		} else {
			for (const person of branch.items) {
				const nid = safeId(branch.id, person.name);
				nodes.push({
					id: nid,
					type: "text",
					text: formatTreePersonCard(person),
					x: x + INDENT,
					y,
					width: cardW,
					height: cardH,
					color: branch.color,
				});
				edges.push({
					id: `e-${nid}`,
					fromNode: branchId,
					fromSide: "left",
					toNode: nid,
					toSide: "left",
					fromEnd: "none",
					toEnd: "none",
					color: branch.color,
				});
				y += cardH + CARD_GAP_Y;
			}
		}

		const countText = branch.kind === "person" ? plural(branch.items.length, "person", "people") : plural(branch.items.length, "thread");
		nodes.push({
			id: branchId,
			type: "text",
			text: `## ${branch.label}\n${countText}`,
			x,
			y: Y_BRANCH,
			width: headerW,
			height: BRANCH_H,
			color: branch.color,
		});
		edges.push({
			id: `e-root-${branch.id}`,
			fromNode: "root",
			fromSide: "bottom",
			toNode: branchId,
			toSide: "top",
			fromEnd: "none",
			toEnd: "none",
			color: branch.color,
		});

		x += headerW + BRANCH_GAP_X;
	}

	const totalWidth = Math.max(560, x - BRANCH_GAP_X);
	const subtitle = dateRange
		? `${plural(input.meetings.length, "transcript")} · ${dateRange}`
		: plural(input.meetings.length, "transcript");
	nodes.push({
		id: "root",
		type: "text",
		text: `# HeyPocket Workspace\n${subtitle}`,
		x: Math.round(totalWidth / 2 - 280),
		y: 0,
		width: 560,
		height: 130,
		color: "5",
	});

	return { nodes, edges };
}

export function renderOverviewTreeCanvas(input: VisualMapInput): string {
	return JSON.stringify(buildOverviewTreeCanvas(input), null, "\t") + "\n";
}
