import { Clipboard } from "./Clipboard";
export { Clipboard };
export {
	type ClipboardHistoryEntry,
	type ClipboardHistoryOptions,
	type ClipboardHistoryStorage,
	ClipboardHistoryStore,
	CLIPBOARD_HISTORY_STORAGE_KEY,
	DEFAULT_CLIPBOARD_HISTORY_DUPLICATE_WINDOW_MS,
	DEFAULT_CLIPBOARD_HISTORY_LIMIT,
	clipboardHistory,
	clearClipboardHistory,
	configureClipboardHistory,
	createMemoryStorage,
	getClipboardHistory,
	recordClipboardHistory,
	seedClipboardHistory,
	subscribeClipboardHistory,
} from "./ClipboardHistory";
export {
	type UseClipboardHistoryResult,
	type UseClipboardResult,
	useClipboard,
	useClipboardHistory,
} from "./useClipboard";
export default Clipboard;
