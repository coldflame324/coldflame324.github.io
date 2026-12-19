<script lang="ts">
import { AUTO_MODE, DARK_MODE, LIGHT_MODE } from "@constants/constants";
import { onDestroy, onMount, tick } from "svelte";
import { setTheme } from "@/utils/setting-utils";

export interface PalettePost {
	slug: string;
	title: string;
	description: string;
	category: string;
	tags: string[];
	url: string;
	published: string;
}

interface Props {
	posts?: PalettePost[];
}

const { posts = [] }: Props = $props();

interface PaletteItem {
	id: string;
	group: string;
	title: string;
	meta: string;
	excerpt?: string;
	action: () => void;
}

let open = $state(false);
let query = $state("");
let activeIdx = $state(0);
let pagefindItems = $state<PaletteItem[]>([]);
let inputEl: HTMLInputElement | undefined = $state();

function navigateTo(targetUrl: string) {
	closePalette();
	const swup = (window as unknown as { swup?: { navigate: (u: string) => void } }).swup;
	if (swup?.navigate) {
		swup.navigate(targetUrl);
	} else {
		window.location.href = targetUrl;
	}
}

const systemCommands: PaletteItem[] = [
	{
		id: "cmd-home",
		group: "页面",
		title: "首页",
		meta: "/",
		action: () => navigateTo("/"),
	},
	{
		id: "cmd-archive",
		group: "页面",
		title: "思想档案馆 · 归档",
		meta: "/archive/",
		action: () => navigateTo("/archive/"),
	},
	{
		id: "cmd-random",
		group: "阅读",
		title: "随机阅读",
		meta: "↗",
		action: () => navigateTo(posts[Math.floor(Math.random() * posts.length)]?.url || "/archive/"),
	},
	{
		id: "cmd-friends",
		group: "页面",
		title: "友链",
		meta: "/friends/",
		action: () => navigateTo("/friends/"),
	},
	{
		id: "cmd-guestbook",
		group: "页面",
		title: "留言板",
		meta: "/guestbook/",
		action: () => navigateTo("/guestbook/"),
	},
	{
		id: "cmd-about",
		group: "页面",
		title: "关于",
		meta: "/about/",
		action: () => navigateTo("/about/"),
	},
	{
		id: "cmd-light",
		group: "主题",
		title: "切换至浅色模式",
		meta: "浅色",
		action: () => {
			setTheme(LIGHT_MODE, true);
			closePalette();
		},
	},
	{
		id: "cmd-dark",
		group: "主题",
		title: "切换至深色模式",
		meta: "深色",
		action: () => {
			setTheme(DARK_MODE, true);
			closePalette();
		},
	},
	{
		id: "cmd-auto",
		group: "主题",
		title: "主题跟随系统",
		meta: "自动",
		action: () => {
			setTheme(AUTO_MODE, true);
			closePalette();
		},
	},
];

const postItems = $derived<PaletteItem[]>(
	posts.map((p, idx) => ({
		id: `post-${p.slug}`,
		group: "文章",
		title: p.title,
		meta: `${String(idx + 1).padStart(2, "0")} · ${p.category || "归档"} · ${p.published}`,
		excerpt: p.description,
		action: () => navigateTo(p.url),
	})),
);

const filteredItems = $derived.by(() => {
	const q = query.trim().toLowerCase();
	if (!q) {
		return [...postItems, ...systemCommands];
	}
	if (pagefindItems.length > 0) {
		const matchedCmds = systemCommands.filter(
			(c) =>
				c.title.toLowerCase().includes(q) || c.meta.toLowerCase().includes(q),
		);
		return [...pagefindItems, ...matchedCmds];
	}
	return [...postItems, ...systemCommands].filter((item) => {
		const hay = `${item.title} ${item.meta} ${item.excerpt || ""}`.toLowerCase();
		return hay.includes(q);
	});
});

let searchTimer: ReturnType<typeof setTimeout> | null = null;

$effect(() => {
	const q = query.trim();
	activeIdx = 0;
	if (searchTimer) clearTimeout(searchTimer);

	if (!q) {
		pagefindItems = [];
		return;
	}

	searchTimer = setTimeout(async () => {
		const pf = (
			window as unknown as {
				pagefind?: {
					search: (
						term: string,
					) => Promise<{
						results: {
							data: () => Promise<{
								url: string;
								meta: { title?: string };
								excerpt?: string;
							}>;
						}[];
					}>;
				};
			}
		).pagefind;

		if (import.meta.env.PROD && pf && typeof pf.search === "function") {
			try {
				const res = await pf.search(q);
				const items = await Promise.all(
					res.results.slice(0, 8).map((r) => r.data()),
				);
				pagefindItems = items.map((item, idx) => ({
					id: `pf-${idx}-${item.url}`,
					group: "命中",
					title: item.meta?.title || item.url,
					meta: item.url,
					excerpt: item.excerpt,
					action: () => navigateTo(item.url),
				}));
				return;
			} catch {
				// fallback to client index
			}
		}
		pagefindItems = [];
	}, 90);
});

async function openPalette() {
	open = true;
	query = "";
	activeIdx = 0;
	await tick();
	inputEl?.focus();
}

function closePalette() {
	open = false;
	query = "";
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

function handleGlobalKeydown(e: KeyboardEvent) {
	if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
		e.preventDefault();
		if (open) closePalette();
		else void openPalette();
		return;
	}
	if (
		!open &&
		e.key === "/" &&
		!e.metaKey &&
		!e.ctrlKey &&
		!e.altKey &&
		!isTypingTarget(e.target)
	) {
		e.preventDefault();
		void openPalette();
		return;
	}
	if (!open) return;

	if (e.key === "Escape") {
		e.preventDefault();
		closePalette();
	} else if (e.key === "ArrowDown") {
		e.preventDefault();
		if (filteredItems.length > 0) {
			activeIdx = (activeIdx + 1) % filteredItems.length;
		}
	} else if (e.key === "ArrowUp") {
		e.preventDefault();
		if (filteredItems.length > 0) {
			activeIdx = (activeIdx - 1 + filteredItems.length) % filteredItems.length;
		}
	} else if (e.key === "Enter") {
		e.preventDefault();
		const target = filteredItems[activeIdx];
		if (target) {
			target.action();
		}
	}
}

function handleOpenEvent() {
	void openPalette();
}

onMount(() => {
	window.addEventListener("keydown", handleGlobalKeydown);
	window.addEventListener("open-command-palette", handleOpenEvent);
});

onDestroy(() => {
	window.removeEventListener("keydown", handleGlobalKeydown);
	window.removeEventListener("open-command-palette", handleOpenEvent);
	if (searchTimer) clearTimeout(searchTimer);
});
</script>

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-black/55 backdrop-blur-[2px]"
		role="dialog"
		aria-modal="true"
		aria-label="站内检索"
		onclick={(e) => {
			if (e.target === e.currentTarget) closePalette();
		}}
	>
		<div class="w-full max-w-2xl border-[1.5px] border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-none">
			<div class="flex items-center justify-between px-4 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs font-bold">
				<span class="flex items-center gap-2">
					<span class="inline-block w-2 h-2 bg-[var(--heat)]"></span>
					站内搜索
				</span>
				<button
					type="button"
					onclick={closePalette}
					class="min-h-[32px] px-2 font-mono text-xs text-[var(--ink-muted)] hover:text-[var(--heat)] cursor-pointer"
				>
					ESC
				</button>
			</div>

			<div class="flex items-center gap-3 px-4 py-3 border-b-[1.5px] border-[var(--border-strong)]">
				<span class="font-mono text-sm font-bold text-[var(--heat)]">&gt;</span>
				<input
					bind:this={inputEl}
					bind:value={query}
					type="text"
					placeholder="搜索文章、标签或页面…"
					class="w-full bg-transparent text-sm md:text-base text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none"
				/>
			</div>

			<div class="max-h-[55vh] overflow-y-auto divide-y divide-[var(--border-hairline)]">
				{#if filteredItems.length === 0}
					<div class="px-4 py-8 text-center text-xs text-[var(--ink-muted)]">
						无匹配结果
					</div>
				{:else}
					{#each filteredItems as item, idx (item.id)}
						<button
							type="button"
							onmouseenter={() => (activeIdx = idx)}
							onclick={() => item.action()}
							class="w-full text-left px-4 py-3 flex items-start justify-between gap-4 transition-colors cursor-pointer {idx ===
							activeIdx
								? 'bg-[var(--ink-primary)] text-[var(--bg-page)]'
								: 'hover:bg-[var(--bg-subtle)]'}"
						>
							<div class="min-w-0 flex-1">
								<div class="flex items-center gap-2.5">
									<span
										class="text-xs font-bold px-1.5 py-0.5 shrink-0 {item.group ===
										'文章' || item.group === '命中'
											? idx === activeIdx
												? 'bg-[var(--heat)] text-[#F7F5F0]'
												: 'bg-[var(--heat-soft)] text-[var(--heat)]'
											: idx === activeIdx
												? 'bg-[var(--cold)] text-[#F7F5F0]'
												: 'bg-[var(--cold-soft)] text-[var(--cold)]'}"
									>
										{item.group}
									</span>
									<span class="font-bold text-sm truncate">{item.title}</span>
								</div>
								{#if item.excerpt}
									<div
										class="mt-1 text-xs line-clamp-1 {idx === activeIdx
											? 'text-[var(--bg-page)]/75'
											: 'text-[var(--ink-muted)]'}"
									>
										{@html item.excerpt}
									</div>
								{/if}
							</div>
							<span
								class="font-mono text-xs shrink-0 pt-0.5 {idx === activeIdx
									? 'text-[var(--bg-page)]/80'
									: 'text-[var(--ink-muted)]'}"
							>
								{item.meta}
							</span>
						</button>
					{/each}
				{/if}
			</div>

			<div class="flex items-center justify-between px-4 py-2 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)] font-mono text-xs text-[var(--ink-muted)]">
				<span>↑↓ 选择 · ↵ 打开</span>
				<span>⌘K 或 / 呼出</span>
			</div>
		</div>
	</div>
{/if}
