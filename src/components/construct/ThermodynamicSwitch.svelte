<script lang="ts">
import {
	AUTO_MODE,
	DARK_MODE,
	LIGHT_MODE,
} from "@constants/constants";
import { onDestroy, onMount } from "svelte";
import type { LIGHT_DARK_MODE } from "@/types/config";
import { getStoredTheme, setTheme } from "@/utils/setting-utils";

interface Props {
	class?: string;
}
const { class: className = "" }: Props = $props();

let mode = $state<LIGHT_DARK_MODE>(AUTO_MODE);
let isDark = $state(false);

function syncState() {
	mode = getStoredTheme();
	isDark = document.documentElement.classList.contains("dark");
}

function chooseMode(next: LIGHT_DARK_MODE) {
	isDark = setTheme(next, true);
	mode = next;
}

function toggleBinary() {
	const next = isDark ? LIGHT_MODE : DARK_MODE;
	chooseMode(next);
}

function isTypingTarget(el: EventTarget | null): boolean {
	if (!(el instanceof HTMLElement)) return false;
	const tag = el.tagName;
	return (
		tag === "INPUT" ||
		tag === "TEXTAREA" ||
		tag === "SELECT" ||
		el.isContentEditable
	);
}

let mql: MediaQueryList | null = null;
let onMqlChange: (() => void) | null = null;
let onThemeEvent: (() => void) | null = null;
let onKeyDown: ((e: KeyboardEvent) => void) | null = null;

onMount(() => {
	syncState();
	mql = window.matchMedia("(prefers-color-scheme: dark)");
	onMqlChange = () => {
		if (getStoredTheme() === AUTO_MODE) {
			isDark = setTheme(AUTO_MODE, false);
		}
	};
	mql.addEventListener("change", onMqlChange);

	onThemeEvent = () => syncState();
	window.addEventListener("theme-change", onThemeEvent);

	onKeyDown = (e: KeyboardEvent) => {
		if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
		if (e.key === "t" || e.key === "T") {
			e.preventDefault();
			toggleBinary();
		} else if (e.key === "g" || e.key === "G") {
			e.preventDefault();
			window.scrollTo({ top: 0, behavior: "smooth" });
		}
	};
	window.addEventListener("keydown", onKeyDown);
});

onDestroy(() => {
	if (mql && onMqlChange) mql.removeEventListener("change", onMqlChange);
	if (onThemeEvent) window.removeEventListener("theme-change", onThemeEvent);
	if (onKeyDown) window.removeEventListener("keydown", onKeyDown);
});
</script>

<div
	class="inline-flex items-stretch border-[1.5px] border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs leading-none select-none {className}"
	role="group"
	aria-label="明暗主题切换"
>
	<button
		type="button"
		onclick={() => chooseMode(LIGHT_MODE)}
		aria-pressed={mode === LIGHT_MODE}
		aria-label="浅色模式"
		title="篝火 · 浅色模式（T）"
		class="inline-flex items-center justify-center w-10 h-10 font-bold transition-colors cursor-pointer {mode ===
		LIGHT_MODE
			? 'bg-[var(--heat)] text-[#F7F5F0]'
			: 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'}"
	>
		<svg class="w-4 h-4 shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
			<circle cx="8" cy="8" r="3.2" />
			<path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1" />
		</svg>
	</button>
	<span class="w-[1px] bg-[var(--border-hairline)]" aria-hidden="true"></span>
	<button
		type="button"
		onclick={() => chooseMode(DARK_MODE)}
		aria-pressed={mode === DARK_MODE}
		aria-label="深色模式"
		title="冷饮 · 深色模式（T）"
		class="inline-flex items-center justify-center w-10 h-10 font-bold transition-colors cursor-pointer {mode ===
		DARK_MODE
			? 'bg-[var(--cold)] text-[var(--bg-page)]'
			: 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'}"
	>
		<svg class="w-4 h-4 shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
			<path d="M13.2 9.8A5.5 5.5 0 0 1 6.2 2.8a5.5 5.5 0 1 0 7 7Z" />
		</svg>
	</button>
	<span class="w-[1px] bg-[var(--border-hairline)]" aria-hidden="true"></span>
	<button
		type="button"
		onclick={() => chooseMode(AUTO_MODE)}
		aria-pressed={mode === AUTO_MODE}
		aria-label="跟随系统"
		title="跟随系统明暗"
		class="inline-flex items-center justify-center w-10 h-10 font-bold transition-colors cursor-pointer {mode ===
		AUTO_MODE
			? 'bg-[var(--ink-primary)] text-[var(--bg-page)]'
			: 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'}"
	>
		<svg class="w-4 h-4 shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
			<rect x="2" y="2.5" width="12" height="8.5" />
			<path d="M5.5 13.5h5M8 11v2.5" />
		</svg>
	</button>
</div>
