/**
 * useClipboard.ts
 * This code is inspired from the @react-native-community/hooks package
 * All credit goes to author of the useClipboard custom hooks.
 * https://github.com/react-native-community/hooks
 */

import { useCallback, useEffect, useState } from "react";
import { type EmitterSubscription, Platform } from "react-native";
import { Clipboard } from "./Clipboard";
import {
	type ClipboardHistoryEntry,
	clearClipboardHistory,
	getClipboardHistory,
	recordClipboardHistory,
	seedClipboardHistory,
	subscribeClipboardHistory,
} from "./ClipboardHistory";

export type UseClipboardResult = [
	string,
	(content: string) => void,
	ClipboardHistoryEntry[],
];

export type UseClipboardHistoryResult = [ClipboardHistoryEntry[], () => void];

const useClipboardHistoryState = () => {
	const [history, setHistory] = useState<ClipboardHistoryEntry[]>(() =>
		getClipboardHistory(),
	);

	useEffect(
		() =>
			subscribeClipboardHistory(() => {
				setHistory(getClipboardHistory());
			}),
		[],
	);

	return [history, setHistory] as const;
};

export const useClipboard = (): UseClipboardResult => {
	const [data, updateClipboardData] = useState("");
	const [history] = useClipboardHistoryState();

	useEffect(() => {
		let active = true;
		let subscription: EmitterSubscription | undefined;

		const updateFromClipboard = (record: boolean) => {
			Clipboard.getString().then((content) => {
				if (!active) {
					return;
				}

				updateClipboardData(content);
				if (record) {
					recordClipboardHistory(content, {
						currentText: content,
						source: "external",
					});
				}
			});
		};

		Clipboard.getString().then((content) => {
			if (!active) {
				return;
			}

			updateClipboardData(content);
			seedClipboardHistory(content);
		});

		if (Platform.OS === "ios" || Platform.OS === "android") {
			subscription = Clipboard.addListener(() => {
				updateFromClipboard(true);
			});
		}

		return () => {
			active = false;
			subscription?.remove();
		};
	}, []);

	const setString = useCallback((content: string) => {
		Clipboard.setString(content);
		updateClipboardData(content);
	}, []);

	return [data, setString, history];
};

export const useClipboardHistory = (): UseClipboardHistoryResult => {
	const [history] = useClipboardHistoryState();

	const clearHistory = useCallback(() => {
		clearClipboardHistory();
	}, []);

	return [history, clearHistory];
};
