<script lang="ts">
import Icon from "@iconify/svelte";
import { onDestroy, onMount } from "svelte";
import { album } from "@/data/album";
import { getAlbumPlayer } from "@/scripts/album-player";

const COLLAPSE_STORAGE_KEY = "coldflame-album-mini-collapsed";

function loadCollapsed(): boolean {
	try {
		return localStorage.getItem(COLLAPSE_STORAGE_KEY) === "1";
	} catch {
		return false;
	}
}

function saveCollapsed(val: boolean): void {
	try {
		localStorage.setItem(COLLAPSE_STORAGE_KEY, val ? "1" : "0");
	} catch {
		// ignore
	}
}

const player = getAlbumPlayer();

let trackIndex = $state(player.index);
let playing = $state(player.playing);
let resumePending = $state(player.resumePending);
let collapsed = $state(loadCollapsed());

const currentTrack = $derived(album.tracks[trackIndex] ?? album.tracks[0]);
const miniCover = "/album/guanshanbei/cover-chibi-512.webp";

let unsubs: (() => void)[] = [];

function sync() {
	trackIndex = player.index;
	playing = player.playing;
	resumePending = player.resumePending;
}

function handleToggle() {
	player.playClickSfx("button");
	player.toggle();
}

function handleNext() {
	player.playClickSfx("button");
	player.next();
}

function setCollapsed(val: boolean) {
	collapsed = val;
	saveCollapsed(val);
}

onMount(() => {
	unsubs.push(
		player.on("state", sync),
		player.on("track", sync),
	);
	sync();
});

onDestroy(() => {
	for (const off of unsubs) off();
	unsubs = [];
});
</script>

{#if collapsed}
	<button
		id="album-mini-bar"
		type="button"
		onclick={() => setCollapsed(false)}
		aria-label="展开音乐播放卡片"
		title={`正在${playing ? "播放" : "暂停"}：${currentTrack.title}（点击展开）`}
		class="fixed left-4 bottom-4 z-40 w-10 h-10 rounded-full card-base !p-0 border-2 border-[#5FA383]/70 shadow-lg flex items-center justify-center overflow-hidden hover:scale-105 active:scale-95 transition"
	>
		<img
			src={miniCover}
			alt={album.title}
			class="w-full h-full object-cover {playing ? 'spin-slow' : ''}"
		/>
		{#if resumePending}
			<span
				class="pointer-events-none absolute inset-0 rounded-full ring-2 ring-[#9FF2C8] animate-ping opacity-75"
			></span>
		{/if}
	</button>
{:else}
	<div
		id="album-mini-bar"
		class="fixed left-4 bottom-4 z-40 card-base !rounded-full border border-[#5FA383]/60 shadow-lg px-2.5 py-1.5 flex items-center gap-2.5 max-w-[calc(100vw-2rem)]"
	>
		<img
			src={miniCover}
			alt={album.title}
			class="w-8 h-8 rounded-full object-cover border border-[#5FA383]/60 shrink-0 {playing
				? 'spin-slow'
				: ''}"
		/>

		<div class="min-w-0 max-w-[8.5rem]">
			<div class="text-xs font-semibold text-90 truncate">
				{currentTrack.title}
			</div>
			<div class="text-[10px] text-50 truncate">
				{album.title} · {album.vocal}
			</div>
		</div>

		<div class="flex items-center gap-1 shrink-0">
			<button
				type="button"
				data-album-play-control
				onclick={handleToggle}
				aria-label={resumePending ? "继续播放" : playing ? "暂停" : "播放"}
				title={resumePending ? "继续播放" : playing ? "暂停" : "播放"}
				class="relative w-7 h-7 rounded-full flex items-center justify-center bg-[#5FA383]/20 hover:bg-[#5FA383]/35 text-[#2E6B4F] dark:text-[#9FF2C8] transition"
			>
				{#if resumePending}
					<span
						class="pointer-events-none absolute inset-0 rounded-full ring-2 ring-[#5FA383] animate-ping opacity-75"
					></span>
				{/if}
				<Icon
					icon={playing
						? "material-symbols:pause-rounded"
						: "material-symbols:play-arrow-rounded"}
					class="text-lg relative z-10"
				/>
			</button>
			<button
				type="button"
				data-album-play-control
				onclick={handleNext}
				aria-label="下一首"
				title="下一首"
				class="w-7 h-7 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 text-75 transition"
			>
				<Icon icon="material-symbols:skip-next-rounded" class="text-lg" />
			</button>
			<a
				href="/"
				data-no-swup
				aria-label="回到观山杯"
				title="回到观山杯互动页"
				class="w-7 h-7 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 text-[#5FA383] transition"
			>
				<Icon icon="material-symbols:album-outline-rounded" class="text-base" />
			</a>
			<button
				type="button"
				onclick={() => setCollapsed(true)}
				aria-label="收起播放器"
				title="收起"
				class="w-6 h-6 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 text-50 transition"
			>
				<Icon icon="material-symbols:keyboard-arrow-down-rounded" class="text-base" />
			</button>
		</div>
	</div>
{/if}

<style>
	@keyframes spinSlow {
		from {
			transform: rotate(0deg);
		}
		to {
			transform: rotate(360deg);
		}
	}

	.spin-slow {
		animation: spinSlow 6s linear infinite;
	}
</style>
