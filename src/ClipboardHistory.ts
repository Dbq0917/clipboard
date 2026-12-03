export interface ClipboardHistoryEntry {
	id: string;
	text: string;
	timestamp: number;
	readonly content?: string;
	readonly value?: string;
	readonly createdAt?: number;
	readonly copiedAt?: number;
	readonly at?: number;
}

export interface ClipboardHistoryStorage {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
}

export interface ClipboardHistoryOptions {
	storage?: ClipboardHistoryStorage;
	storageKey?: string;
	limit?: number;
	duplicateWindowMs?: number;
	now?: () => number;
	idFactory?: () => string;
}

export interface RecordClipboardHistoryOptions {
	currentText?: string;
	timestamp?: number;
	limit?: number;
	duplicateWindowMs?: number;
	source?: "local" | "external";
}

export const DEFAULT_CLIPBOARD_HISTORY_LIMIT = 100;
export const DEFAULT_CLIPBOARD_HISTORY_DUPLICATE_WINDOW_MS = 2000;
export const CLIPBOARD_HISTORY_STORAGE_KEY = "@react-native-clipboard/history";

const LEGACY_STORAGE_KEYS = [
	"clipboard_history",
	"clipboard-history",
	"clipboardHistory",
	"RNCClipboard_HISTORY",
	"@react-native-clipboard/clipboard-history",
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const getStringField = (
	value: Record<string, unknown>,
	keys: string[],
): string | undefined => {
	for (const key of keys) {
		const field = value[key];
		if (typeof field === "string") {
			return field;
		}
	}
	return undefined;
};

const getNumberField = (
	value: Record<string, unknown>,
	keys: string[],
): number | undefined => {
	for (const key of keys) {
		const field = value[key];
		if (typeof field === "number" && Number.isFinite(field)) {
			return field;
		}
	}
	return undefined;
};

const looksLikeStoredHistory = (value: unknown): boolean => {
	if (typeof value === "string") {
		return true;
	}

	if (Array.isArray(value)) {
		return value.every(
			(item) =>
				typeof item === "string" ||
				(isRecord(item) &&
					getStringField(item, ["text", "content", "value", "string"]) !==
						undefined),
		);
	}

	return isRecord(value) && Array.isArray(value.entries);
};

const safeGetItem = (
	storage: ClipboardHistoryStorage,
	key: string,
): string | null => {
	try {
		return storage.getItem(key);
	} catch {
		return null;
	}
};

const safeSetItem = (
	storage: ClipboardHistoryStorage,
	key: string,
	value: string,
) => {
	try {
		storage.setItem(key, value);
	} catch {
		return;
	}
};

const safeRemoveItem = (storage: ClipboardHistoryStorage, key: string) => {
	try {
		storage.removeItem(key);
	} catch {
		return;
	}
};

const createHistoryEntry = (
	id: string,
	text: string,
	timestamp: number,
): ClipboardHistoryEntry => {
	const entry = { id, text, timestamp } as ClipboardHistoryEntry;

	Object.defineProperties(entry, {
		content: { get: () => text, enumerable: false },
		value: { get: () => text, enumerable: false },
		createdAt: { get: () => timestamp, enumerable: false },
		copiedAt: { get: () => timestamp, enumerable: false },
		at: { get: () => timestamp, enumerable: false },
	});

	return entry;
};

const getDefaultStorage = (): ClipboardHistoryStorage | undefined => {
	try {
		if (
			typeof localStorage !== "undefined" &&
			typeof localStorage.getItem === "function"
		) {
			return localStorage;
		}
	} catch {
		return undefined;
	}

	return undefined;
};

export const createMemoryStorage = (): ClipboardHistoryStorage => {
	const values = new Map<string, string>();

	return {
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, value) => {
			values.set(key, value);
		},
		removeItem: (key) => {
			values.delete(key);
		},
	};
};

type Listener = () => void;

export class ClipboardHistoryStore {
	private entries: ClipboardHistoryEntry[] | null = null;
	private currentText = "";
	private storage: ClipboardHistoryStorage;
	private storageKey: string;
	private limit: number;
	private duplicateWindowMs: number;
	private now: () => number;
	private idFactory: () => string;
	private nextID = 0;
	private listeners = new Set<Listener>();
	private lastLocalWrite: { text: string; timestamp: number } | null = null;

	constructor(options: ClipboardHistoryOptions = {}) {
		this.storage =
			options.storage ?? getDefaultStorage() ?? createMemoryStorage();
		this.storageKey = options.storageKey ?? CLIPBOARD_HISTORY_STORAGE_KEY;
		this.limit = this.normalizeLimit(
			options.limit ?? DEFAULT_CLIPBOARD_HISTORY_LIMIT,
		);
		this.duplicateWindowMs = Math.max(
			0,
			options.duplicateWindowMs ??
				DEFAULT_CLIPBOARD_HISTORY_DUPLICATE_WINDOW_MS,
		);
		this.now = options.now ?? Date.now;
		this.idFactory = options.idFactory ?? (() => this.createID());
	}

	configure(options: ClipboardHistoryOptions = {}) {
		if (options.storage) {
			this.storage = options.storage;
		}
		if (options.storageKey) {
			this.storageKey = options.storageKey;
		}
		if (options.limit !== undefined) {
			this.limit = this.normalizeLimit(options.limit);
		}
		if (options.duplicateWindowMs !== undefined) {
			this.duplicateWindowMs = Math.max(0, options.duplicateWindowMs);
		}
		if (options.now) {
			this.now = options.now;
		}
		if (options.idFactory) {
			this.idFactory = options.idFactory;
		}

		this.entries = null;
		this.currentText = "";
		this.nextID = 0;
		this.lastLocalWrite = null;
	}

	getHistory(): ClipboardHistoryEntry[] {
		this.hydrate();
		return this.copyEntries();
	}

	seed(text: string): ClipboardHistoryEntry[] {
		this.hydrate();

		if (!text) {
			return this.copyEntries();
		}

		const existingIndex = this.entries?.findIndex(
			(entry) => entry.text === text,
		);

		if (existingIndex !== undefined && existingIndex >= 0) {
			const [entry] = this.entries?.splice(existingIndex, 1) ?? [];
			if (entry) {
				this.entries?.unshift(entry);
			}
			this.currentText = text;
			if (this.trim()) {
				this.persist();
			}
			this.notify();
			return this.copyEntries();
		}

		return this.record(text, { currentText: text });
	}

	record(
		text: string,
		options: RecordClipboardHistoryOptions = {},
	): ClipboardHistoryEntry[] {
		this.hydrate();

		if (!text) {
			return this.copyEntries();
		}

		const timestamp = options.timestamp ?? this.now();
		const duplicateWindowMs =
			options.duplicateWindowMs ?? this.duplicateWindowMs;

		if (options.limit !== undefined) {
			this.limit = this.normalizeLimit(options.limit);
		}

		const duplicate = this.entries?.find(
			(entry) =>
				entry.text === text &&
				timestamp - entry.timestamp >= 0 &&
				timestamp - entry.timestamp <= duplicateWindowMs,
		);

		this.currentText = options.currentText ?? text;

		if (
			options.source === "external" &&
			this.lastLocalWrite?.text === text &&
			this.entries?.some((entry) => entry.text === text)
		) {
			if (this.trim()) {
				this.persist();
				this.notify();
			}
			return this.copyEntries();
		}

		if (duplicate) {
			if (this.trim()) {
				this.persist();
				this.notify();
			}
			return this.copyEntries();
		}

		this.entries?.unshift(
			createHistoryEntry(this.createUniqueID(timestamp), text, timestamp),
		);

		if (options.source === "local") {
			this.lastLocalWrite = { text, timestamp };
		} else if (this.lastLocalWrite?.text !== text) {
			this.lastLocalWrite = null;
		}

		this.trim();
		this.persist();
		this.notify();

		return this.copyEntries();
	}

	clear() {
		this.hydrate();
		this.entries = [];
		this.currentText = "";
		this.lastLocalWrite = null;
		this.removeStoredHistory();
		this.notify();
	}

	subscribe(listener: Listener) {
		this.hydrate();
		this.listeners.add(listener);

		return () => {
			this.listeners.delete(listener);
		};
	}

	private normalizeLimit(limit: number): number {
		if (!Number.isFinite(limit)) {
			return DEFAULT_CLIPBOARD_HISTORY_LIMIT;
		}

		return Math.max(1, Math.floor(limit));
	}

	private hydrate() {
		if (this.entries !== null) {
			return;
		}

		const stored = this.readStoredHistory();
		if (stored === null) {
			this.entries = [];
			return;
		}

		const parsed = this.parseStoredHistory(stored);
		this.entries = parsed.entries;
		this.currentText = parsed.currentText ?? this.entries[0]?.text ?? "";
		this.trim();
		this.persist();
	}

	private readStoredHistory(): string | null {
		for (const key of [this.storageKey, ...LEGACY_STORAGE_KEYS]) {
			const value = safeGetItem(this.storage, key);
			if (value !== null) {
				return value;
			}
		}

		return null;
	}

	private removeStoredHistory() {
		for (const key of [this.storageKey, ...LEGACY_STORAGE_KEYS]) {
			safeRemoveItem(this.storage, key);
		}
	}

	private parseStoredHistory(raw: string): {
		entries: ClipboardHistoryEntry[];
		currentText?: string;
	} {
		const trimmed = raw.trim();
		if (!trimmed) {
			return { entries: [] };
		}

		let parsed: unknown = raw;
		try {
			const decoded = JSON.parse(trimmed);
			if (looksLikeStoredHistory(decoded)) {
				parsed = decoded;
			}
		} catch {
			parsed = raw;
		}

		return this.normalizeStoredHistory(parsed);
	}

	private normalizeStoredHistory(value: unknown): {
		entries: ClipboardHistoryEntry[];
		currentText?: string;
	} {
		if (typeof value === "string") {
			if (!value) {
				return { entries: [] };
			}

			const timestamp = this.now();
			return {
				entries: [
					createHistoryEntry(this.createUniqueID(timestamp), value, timestamp),
				],
				currentText: value,
			};
		}

		if (Array.isArray(value)) {
			return { entries: this.normalizeEntries(value) };
		}

		if (isRecord(value)) {
			if (Array.isArray(value.entries)) {
				return {
					entries: this.normalizeEntries(value.entries),
					currentText: getStringField(value, [
						"currentText",
						"current",
						"text",
					]),
				};
			}

			const text = getStringField(value, [
				"text",
				"content",
				"value",
				"string",
			]);
			if (text) {
				return {
					entries: this.normalizeEntries([value]),
					currentText: text,
				};
			}
		}

		return { entries: [] };
	}

	private normalizeEntries(items: unknown[]): ClipboardHistoryEntry[] {
		const now = this.now();
		const entries: ClipboardHistoryEntry[] = [];

		items.forEach((item, index) => {
			if (typeof item === "string") {
				if (item) {
					entries.push(
						createHistoryEntry(
							this.createUniqueID(now - index),
							item,
							now - index,
						),
					);
				}
				return;
			}

			if (!isRecord(item)) {
				return;
			}

			const text = getStringField(item, ["text", "content", "value", "string"]);
			if (!text) {
				return;
			}

			const timestamp =
				getNumberField(item, ["timestamp", "createdAt", "copiedAt", "at"]) ??
				now - index;
			const rawID = item.id;
			const id =
				typeof rawID === "string" || typeof rawID === "number"
					? String(rawID)
					: this.createUniqueID(timestamp);

			entries.push(createHistoryEntry(id, text, timestamp));
		});

		const seenIDs = new Set<string>();
		for (const entry of entries) {
			if (seenIDs.has(entry.id)) {
				entry.id = this.createUniqueID(entry.timestamp, seenIDs);
			}
			seenIDs.add(entry.id);
		}

		return entries.sort((a, b) => b.timestamp - a.timestamp);
	}

	private trim(): boolean {
		if (!this.entries) {
			return false;
		}

		let changed = false;

		while (this.entries.length > this.limit) {
			let removeIndex = -1;

			for (let index = this.entries.length - 1; index >= 0; index -= 1) {
				if (this.entries[index].text !== this.currentText) {
					removeIndex = index;
					break;
				}
			}

			if (removeIndex === -1) {
				if (this.entries.length <= 1) {
					break;
				}
				removeIndex = this.entries.length - 1;
			}

			this.entries.splice(removeIndex, 1);
			changed = true;
		}

		return changed;
	}

	private copyEntries(): ClipboardHistoryEntry[] {
		return (this.entries ?? []).map((entry) =>
			createHistoryEntry(entry.id, entry.text, entry.timestamp),
		);
	}

	private createID(): string {
		this.nextID += 1;
		return `${this.now()}-${this.nextID}`;
	}

	private createUniqueID(timestamp: number, existingIDs?: Set<string>): string {
		let id = this.idFactory();
		let attempts = 0;
		const exists = () =>
			existingIDs
				? existingIDs.has(id)
				: (this.entries?.some((entry) => entry.id === id) ?? false);

		while (exists() && attempts < 100) {
			this.nextID += 1;
			id = `${this.idFactory()}-${this.nextID}`;
			attempts += 1;
		}

		if (exists()) {
			this.nextID += 1;
			id = `${timestamp}-${this.nextID}`;
		}

		return id || `${timestamp}-${this.nextID}`;
	}

	private persist() {
		if (!this.entries) {
			return;
		}
		safeSetItem(this.storage, this.storageKey, JSON.stringify(this.entries));
	}

	private notify() {
		for (const listener of this.listeners) {
			try {
				listener();
			} catch {}
		}
	}
}

export const clipboardHistory = new ClipboardHistoryStore();

export const configureClipboardHistory = (
	options: ClipboardHistoryOptions = {},
): void => {
	clipboardHistory.configure(options);
};

export const getClipboardHistory = (): ClipboardHistoryEntry[] =>
	clipboardHistory.getHistory();

export const seedClipboardHistory = (text: string): ClipboardHistoryEntry[] =>
	clipboardHistory.seed(text);

export const recordClipboardHistory = (
	text: string,
	options?: RecordClipboardHistoryOptions,
): ClipboardHistoryEntry[] => clipboardHistory.record(text, options);

export const clearClipboardHistory = (): void => {
	clipboardHistory.clear();
};

export const subscribeClipboardHistory = (listener: Listener): (() => void) =>
	clipboardHistory.subscribe(listener);
