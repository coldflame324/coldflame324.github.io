import {
	AUTO_MODE,
	DARK_MODE,
	DEFAULT_THEME,
	LIGHT_MODE,
} from "@constants/constants";
import { expressiveCodeConfig } from "@/config";
import type { LIGHT_DARK_MODE } from "@/types/config";

export function applyThemeToDocument(theme: LIGHT_DARK_MODE): boolean {
	let isDark = false;
	switch (theme) {
		case LIGHT_MODE:
			isDark = false;
			break;
		case DARK_MODE:
			isDark = true;
			break;
		case AUTO_MODE:
			isDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
			break;
	}
	document.documentElement.classList.toggle("dark", isDark);
	document.documentElement.setAttribute(
		"data-theme",
		expressiveCodeConfig.theme,
	);
	return isDark;
}

export function triggerThemeWipe(): void {
	if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
	const wipe = document.getElementById("theme-wipe");
	if (!wipe) return;
	wipe.classList.remove("wiping");
	void wipe.offsetWidth;
	wipe.classList.add("wiping");
}

export function setTheme(theme: LIGHT_DARK_MODE, withWipe = true): boolean {
	try {
		localStorage.setItem("theme", theme);
	} catch {
		// ignore storage errors
	}
	if (withWipe) triggerThemeWipe();
	const isDark = applyThemeToDocument(theme);
	window.dispatchEvent(
		new CustomEvent("theme-change", { detail: { theme, isDark } }),
	);
	return isDark;
}

export function getStoredTheme(): LIGHT_DARK_MODE {
	try {
		return (
			(localStorage.getItem("theme") as LIGHT_DARK_MODE) || DEFAULT_THEME
		);
	} catch {
		return DEFAULT_THEME;
	}
}
