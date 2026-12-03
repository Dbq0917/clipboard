const {
	ClipboardHistoryStore,
	CLIPBOARD_HISTORY_STORAGE_KEY,
	createMemoryStorage,
} = require("../src/ClipboardHistory");

describe("clipboard history", () => {
	it("caps growth, keeps the current text, and shares the same read across processes", () => {
		const storage = createMemoryStorage();
		let now = 1_000;
		const processA = new ClipboardHistoryStore({
			storage,
			limit: 5,
			duplicateWindowMs: 10,
			now: () => now,
		});

		for (let index = 0; index < 20; index += 1) {
			processA.record(`entry-${index}`, { timestamp: now });
			now += 50;
		}

		expect(processA.getHistory()).toHaveLength(5);
		expect(processA.getHistory().map((entry) => entry.text)).toEqual([
			"entry-19",
			"entry-18",
			"entry-17",
			"entry-16",
			"entry-15",
		]);

		processA.record("entry-20", {
			timestamp: now,
			currentText: "entry-15",
		});

		const capped = processA.getHistory();
		expect(capped).toHaveLength(5);
		expect(capped[0].text).toBe("entry-20");
		expect(capped.some((entry) => entry.text === "entry-15")).toBe(true);
		expect(capped.some((entry) => entry.text === "entry-16")).toBe(false);

		const processB = new ClipboardHistoryStore({
			storage,
			limit: 5,
			now: () => now,
		});
		expect(processB.getHistory()).toEqual(capped);
	});

	it("deduplicates repeated text inside the duplicate window", () => {
		let now = 1_000;
		const store = new ClipboardHistoryStore({
			duplicateWindowMs: 2_000,
			now: () => now,
		});

		store.record("https://example.com", { timestamp: now });
		store.record("https://example.com", { timestamp: now + 100 });
		store.record("https://example.com", { timestamp: now + 200 });

		expect(store.getHistory()).toHaveLength(1);

		now += 3_000;
		store.record("https://example.com", { timestamp: now });
		expect(store.getHistory()).toHaveLength(2);
	});

	it("migrates a previously stored single string", () => {
		const storage = createMemoryStorage();
		storage.setItem(CLIPBOARD_HISTORY_STORAGE_KEY, "外卖备注：少辣");

		const history = new ClipboardHistoryStore({ storage }).getHistory();

		expect(history).toHaveLength(1);
		expect(history[0].text).toBe("外卖备注：少辣");
		expect(history[0].id).toEqual(expect.any(String));
		expect(history[0].timestamp).toEqual(expect.any(Number));
	});
});
