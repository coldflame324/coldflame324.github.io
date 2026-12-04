<script lang="ts">
import Icon from "@iconify/svelte";
import { onDestroy, onMount } from "svelte";
import {
	type CameraPreset,
	type DeskSceneHandle,
	type HitTarget,
	createDeskScene,
} from "@/components/album/scene";
import { album } from "@/data/album";
import {
	type LoopMode,
	formatDuration,
	getAlbumPlayer,
} from "@/scripts/album-player";

const presetTabs: { id: CameraPreset; label: string }[] = [
	{ id: "overview", label: "全景" },
	{ id: "cd", label: "CD机" },
	{ id: "frame", label: "相框" },
	{ id: "notebook", label: "歌词本" },
	{ id: "monitor", label: "显示屏" },
];

let stageEl: HTMLDivElement | undefined;
let sceneHandle: DeskSceneHandle | null = null;
let player: ReturnType<typeof getAlbumPlayer> | null = null;

let introReady = $state(false);
let exiting = $state(false);
let webglFailed = $state(false);

let preset = $state<CameraPreset>("overview");
let trackIndex = $state(0);
let playing = $state(false);
let resumePending = $state(false);
let currentTime = $state(0);
let duration = $state(album.tracks[0]?.duration ?? 192);
let loopMode = $state<LoopMode>("all");
let lidOpen = $state(false);

let notebookPage = $state(0);
let notebookTotalPages = $state(1);
let fullLyricsModalOpen = $state(false);

let lyricLineIndex = $state(0);
let lyricInterval: ReturnType<typeof setInterval> | null = null;
let seeking = false;
let seekPreviewTime = 0;

const currentTrack = $derived(album.tracks[trackIndex] ?? album.tracks[0]);
const lyricLines = $derived(
	currentTrack.lyrics
		.split("\n")
		.map((l) => l.trim())
		.filter((l) => l.length > 0),
);
const activeLyricLine = $derived(
	lyricLines[lyricLineIndex % Math.max(1, lyricLines.length)] ?? "",
);
const progressPct = $derived(
	duration > 0
		? Math.min(
				100,
				Math.max(
					0,
					((seeking ? seekPreviewTime : currentTime) / duration) * 100,
				),
			)
		: 0,
);

function syncFromPlayer() {
	if (!player) return;
	const prevTrack = trackIndex;
	trackIndex = player.index;
	playing = player.playing;
	resumePending = player.resumePending;
	loopMode = player.loop;
	if (!seeking) {
		currentTime = player.getTime();
	}
	duration = player.getDuration();
	if (playing && lidOpen) {
		lidOpen = false;
		sceneHandle?.setLidOpen(false);
	}
	if (prevTrack !== trackIndex) {
		lyricLineIndex = 0;
		notebookPage = 0;
		sceneHandle?.setNotebookPage(0);
	}
}

function playPentatonicChime() {
	try {
		const Ctor =
			window.AudioContext ||
			(window as unknown as { webkitAudioContext?: typeof AudioContext })
				.webkitAudioContext;
		if (!Ctor) return;
		const ctx = new Ctor();
		const notes = [523.25, 659.25, 783.99, 1046.5];
		const freq = notes[Math.floor(Math.random() * notes.length)];
		const osc = ctx.createOscillator();
		const gain = ctx.createGain();
		osc.type = "sine";
		osc.frequency.setValueAtTime(freq, ctx.currentTime);
		gain.gain.setValueAtTime(0.08, ctx.currentTime);
		gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.7);
		osc.connect(gain);
		gain.connect(ctx.destination);
		osc.start();
		osc.stop(ctx.currentTime + 0.72);
		setTimeout(() => void ctx.close(), 800);
	} catch {
		// ignore audio chime errors
	}
}

function handleToggleLid() {
	if (!player) return;
	player.playClickSfx("eject");
	lidOpen = !lidOpen;
	sceneHandle?.setLidOpen(lidOpen);
	if (lidOpen && player.playing) {
		player.pause();
	}
}

function handlePlayToggle() {
	if (!player) return;
	player.playClickSfx("button");
	if (!player.playing && lidOpen) {
		lidOpen = false;
		sceneHandle?.setLidOpen(false);
	}
	player.toggle();
}

function handleSelectTrack(idx: number) {
	if (!player) return;
	player.playClickSfx("button");
	if (lidOpen) {
		lidOpen = false;
		sceneHandle?.setLidOpen(false);
	}
	lyricLineIndex = 0;
	notebookPage = 0;
	sceneHandle?.setNotebookPage(0);
	player.play(idx);
}

function handlePrev() {
	if (!player) return;
	player.playClickSfx("button");
	if (lidOpen) {
		lidOpen = false;
		sceneHandle?.setLidOpen(false);
	}
	player.prev();
}

function handleNext() {
	if (!player) return;
	player.playClickSfx("button");
	if (lidOpen) {
		lidOpen = false;
		sceneHandle?.setLidOpen(false);
	}
	player.next();
}

function handleToggleLoop() {
	if (!player) return;
	player.playClickSfx("button");
	player.toggleLoop();
}

function handleSeekInput(e: Event) {
	const input = e.currentTarget as HTMLInputElement;
	seeking = true;
	seekPreviewTime = (Number.parseFloat(input.value) / 100) * duration;
}

function handleSeekCommit(e: Event) {
	const input = e.currentTarget as HTMLInputElement;
	const targetTime = (Number.parseFloat(input.value) / 100) * duration;
	seeking = false;
	currentTime = targetTime;
	player?.seek(targetTime);
}

function selectPreset(next: CameraPreset) {
	preset = next;
	sceneHandle?.setPreset(next);
}

function turnNotebookPage(delta: number) {
	const next = Math.max(
		0,
		Math.min(notebookTotalPages - 1, notebookPage + delta),
	);
	notebookPage = next;
	sceneHandle?.setNotebookPage(next);
	player?.playClickSfx("button");
}

function handleHit(target: HitTarget) {
	switch (target) {
		case "btn-eject":
			sceneHandle?.triggerButtonPress("btn-eject");
			handleToggleLid();
			break;
		case "btn-prev":
			sceneHandle?.triggerButtonPress("btn-prev");
			handlePrev();
			break;
		case "btn-play":
			sceneHandle?.triggerButtonPress("btn-play");
			handlePlayToggle();
			break;
		case "btn-next":
			sceneHandle?.triggerButtonPress("btn-next");
			handleNext();
			break;
		case "btn-loop":
			sceneHandle?.triggerButtonPress("btn-loop");
			handleToggleLoop();
			break;
		case "lid":
			handleToggleLid();
			break;
		case "disc":
			handlePlayToggle();
			break;
		case "prop-frame":
			selectPreset(preset === "frame" ? "overview" : "frame");
			break;
		case "prop-notebook":
			selectPreset(preset === "notebook" ? "overview" : "notebook");
			break;
		case "prop-monitor":
			selectPreset(preset === "monitor" ? "overview" : "monitor");
			break;
		case "prop-cup":
			sceneHandle?.triggerCupPulse();
			playPentatonicChime();
			handleNext();
			break;
	}
}

function handleVolumeDrag(delta: number) {
	if (!player) return;
	player.setVolume(player.volume + delta);
	sceneHandle?.showVolumeHud(player.volume);
}

function handleEnterBlog(e: MouseEvent) {
	if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
		player?.saveSession();
		return;
	}
	e.preventDefault();
	if (exiting) return;
	exiting = true;
	player?.saveSession();
	setTimeout(() => {
		window.location.href = "/blog/";
	}, 550);
}

let unsubs: (() => void)[] = [];
let resizeObserver: ResizeObserver | null = null;

onMount(async () => {
	player = getAlbumPlayer();
	unsubs.push(
		player.on("state", syncFromPlayer),
		player.on("track", syncFromPlayer),
		player.on("time", () => {
			if (!seeking && player) {
				currentTime = player.getTime();
				duration = player.getDuration();
			}
		}),
	);
	syncFromPlayer();

	const veil = document.getElementById("intro-veil");
	if (veil) {
		veil.style.opacity = "0";
		setTimeout(() => {
			veil.style.display = "none";
		}, 750);
	}
	requestAnimationFrame(() => {
		introReady = true;
	});

	lyricInterval = setInterval(() => {
		if (!player?.playing || lyricLines.length <= 1) return;
		lyricLineIndex = (lyricLineIndex + 1) % lyricLines.length;
	}, 3600);

	const onKeyDown = (e: KeyboardEvent) => {
		if (e.key === "Escape") {
			if (fullLyricsModalOpen) {
				fullLyricsModalOpen = false;
			} else if (preset !== "overview") {
				selectPreset("overview");
			}
		}
	};
	window.addEventListener("keydown", onKeyDown);

	if (stageEl) {
		if (typeof WebGL2RenderingContext === "undefined") {
			webglFailed = true;
		} else {
			try {
				sceneHandle = await createDeskScene(
					stageEl,
					{ discUrl: album.disc, coverUrl: album.cover },
					{
						onHit: handleHit,
						onVolumeDrag: handleVolumeDrag,
						onPresetChange: (next) => {
							preset = next;
						},
						onNotebookPageChange: (p, total) => {
							notebookPage = p;
							notebookTotalPages = total;
						},
						getState: () => ({
							playing: player?.playing ?? false,
							trackNo: player?.currentTrack?.no ?? 1,
							trackTitle: player?.currentTrack?.title ?? album.title,
							vocal: album.vocal,
							albumTitle: album.title,
							time: player?.getTime() ?? 0,
							duration: player?.getDuration() ?? 192,
							volume: player?.volume ?? 0.7,
							loop: player?.loop ?? "all",
							analyser: player?.getAnalyser() ?? null,
							tracks: album.tracks,
							activeLyricLine,
							currentLyrics: currentTrack.lyrics,
						}),
					},
				);
				notebookTotalPages = sceneHandle.getNotebookPageCount();
				resizeObserver = new ResizeObserver(() => {
					sceneHandle?.resize();
				});
				resizeObserver.observe(stageEl);
			} catch {
				webglFailed = true;
			}
		}
	}

	return () => {
		window.removeEventListener("keydown", onKeyDown);
	};
});

onDestroy(() => {
	for (const off of unsubs) off();
	unsubs = [];
	if (lyricInterval) clearInterval(lyricInterval);
	resizeObserver?.disconnect();
	resizeObserver = null;
	sceneHandle?.dispose();
	sceneHandle = null;
});
</script>

<div class="relative w-screen h-screen overflow-hidden select-none">
	<!-- Fullscreen 3D Window-side Desk Diorama or WebGL Fallback -->
	{#if webglFailed}
		<div class="fixed inset-0 z-10 overflow-y-auto px-5 pt-24 pb-28 flex items-center justify-center">
			<div class="glass-card max-w-3xl w-full rounded-3xl p-6 md:p-8 flex flex-col md:flex-row gap-6 items-center shadow-xl">
				<img
					src={album.cover}
					alt="观山杯专辑封面"
					class="w-56 h-56 md:w-64 md:h-64 rounded-2xl object-cover border border-[#36423C]/15 shadow-lg shrink-0"
				/>
				<div class="flex-1 min-w-0 w-full space-y-3">
					<div>
						<h1 class="font-serif-cn text-2xl font-bold text-[#1F2D27] tracking-widest">
							{album.title}
						</h1>
						<p class="text-xs text-[#566860] mt-0.5">
							{album.artist} 作品 · {album.vocal} 演唱
						</p>
					</div>
					<ul class="space-y-1">
						{#each album.tracks as track, idx}
							<li>
								<button
									type="button"
									data-album-play-control
									onclick={() => handleSelectTrack(idx)}
									class="w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-sm transition
									{idx === trackIndex
										? 'bg-[#4F9474]/15 text-[#2E5E48] font-semibold'
										: 'text-[#1F2D27]/85 hover:bg-black/5'}"
								>
									<span>0{track.no} · {track.title}</span>
									<span class="font-mono-lcd text-xs text-[#566860]">
										{formatDuration(track.duration)}
									</span>
								</button>
							</li>
						{/each}
					</ul>
					<div class="max-h-36 overflow-y-auto text-xs leading-6 text-[#36423C] whitespace-pre-line border-l-2 border-[#4F9474]/50 pl-3">
						{currentTrack.lyrics}
					</div>
				</div>
			</div>
		</div>
	{:else}
		<div
			bind:this={stageEl}
			class="fixed inset-0 w-full h-full z-10"
			aria-label="白色窗台床边 3D 桌面布景，可拖拽调整视角，点击 CD 机、相框、歌词本、显示屏与观山杯进行互动"
		></div>
	{/if}

	<!-- Top Floating HUD -->
	<header class="pointer-events-none fixed top-0 inset-x-0 z-30 px-4 md:px-8 pt-4 md:pt-5 flex flex-wrap items-start justify-between gap-3">
		<!-- Top-left Minimal Brand Pill -->
		<div class="pointer-events-auto glass-card rounded-2xl px-3.5 py-2 shadow-sm">
			<div class="text-sm font-semibold tracking-wider text-[#1F2D27]">
				篝火边，冷饮摊
			</div>
			<p class="text-[11px] text-[#3B785B] mt-0.5 tracking-wider font-serif-cn">
				《{album.title}》 · {album.vocal}
			</p>
		</div>

		<!-- Top-right: View Presets + Enter Blog CTA -->
		<div class="pointer-events-auto flex flex-wrap items-center justify-end gap-2.5 max-w-full">
			{#if !webglFailed}
				<nav
					aria-label="桌面视角切换"
					class="glass-card flex items-center gap-1 rounded-full p-1 shadow-sm overflow-x-auto max-w-[calc(100vw-2rem)]"
				>
					{#each presetTabs as tab}
						<button
							type="button"
							onclick={() => selectPreset(tab.id)}
							class="px-2.5 md:px-3 py-1 rounded-full text-xs whitespace-nowrap transition
							{preset === tab.id
								? 'bg-[#4F9474] text-white font-semibold shadow-sm'
								: 'text-[#36423C] hover:text-[#2E5E48] hover:bg-black/5'}"
						>
							{tab.label}
						</button>
					{/each}
				</nav>
			{/if}

			<a
				href="/blog/"
				onclick={handleEnterBlog}
				class="cta-pill group relative inline-flex items-center gap-2 px-4 md:px-5 py-2 rounded-full text-xs md:text-sm font-semibold text-[#1F2D27] shadow-sm transition-all duration-300 shrink-0 {introReady
					? 'cta-in'
					: 'opacity-0'}"
			>
				<span class="cta-border" aria-hidden="true"></span>
				<span class="relative z-10 flex items-center gap-1.5">
					<span>进入博客</span>
					<span class="inline-block transition-transform duration-300 group-hover:translate-x-1 text-[#4F9474]">→</span>
				</span>
				<span class="cta-sheen" aria-hidden="true"></span>
			</a>
		</div>
	</header>

	<!-- Focus Context Controls (above bottom playback bar) -->
	{#if !webglFailed && preset !== "overview"}
		<div class="pointer-events-none fixed bottom-[5.4rem] md:bottom-[4.8rem] inset-x-0 z-30 flex flex-col items-center gap-2 px-4">
			{#if preset === "notebook"}
				<div class="pointer-events-auto glass-card flex items-center gap-2 rounded-full px-3.5 py-1.5 shadow-md text-xs">
					<button
						type="button"
						onclick={() => turnNotebookPage(-1)}
						disabled={notebookPage <= 0}
						class="px-2 py-0.5 rounded-full hover:bg-black/5 disabled:opacity-35 text-[#1F2D27] transition"
					>
						← 上一页
					</button>
					<span class="font-mono-lcd text-[#3B785B] font-semibold px-1">
						{notebookPage + 1} / {notebookTotalPages}
					</span>
					<button
						type="button"
						onclick={() => turnNotebookPage(1)}
						disabled={notebookPage >= notebookTotalPages - 1}
						class="px-2 py-0.5 rounded-full hover:bg-black/5 disabled:opacity-35 text-[#1F2D27] transition"
					>
						下一页 →
					</button>
					<span class="w-px h-3.5 bg-[#36423C]/15"></span>
					<button
						type="button"
						onclick={() => (fullLyricsModalOpen = !fullLyricsModalOpen)}
						class="px-2 py-0.5 rounded-full text-[#2E5E48] font-medium hover:bg-[#4F9474]/15 transition"
					>
						{fullLyricsModalOpen ? "收起文本歌词" : "展开完整文本歌词"}
					</button>
				</div>
			{/if}

			<button
				type="button"
				onclick={() => selectPreset("overview")}
				class="pointer-events-auto glass-card inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] text-[#1F2D27] hover:text-[#2E5E48] shadow-sm transition"
			>
				<Icon icon="material-symbols:zoom-out-map-rounded" class="text-sm text-[#4F9474]" />
				<span>返回全景 (Esc)</span>
			</button>
		</div>
	{/if}

	<!-- Optional Full-Text Lyrics Sheet for Notebook Reading -->
	{#if fullLyricsModalOpen}
		<div class="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#1F2D27]/25 backdrop-blur-xs">
			<div class="max-w-lg w-full rounded-3xl p-6 bg-white/95 backdrop-blur-xl border border-[#36423C]/15 shadow-2xl">
				<div class="flex items-center justify-between mb-3">
					<div>
						<h2 class="font-serif-cn text-lg font-semibold text-[#1F2D27]">
							Track.{currentTrack.no} {currentTrack.title}
						</h2>
						<p class="text-[11px] text-[#566860]">
							{album.title} · {album.vocal}
						</p>
					</div>
					<button
						type="button"
						onclick={() => (fullLyricsModalOpen = false)}
						aria-label="关闭完整歌词"
						class="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/5 text-[#566860]"
					>
						<Icon icon="material-symbols:close-rounded" class="text-lg" />
					</button>
				</div>
				<div class="max-h-[55vh] overflow-y-auto pr-2 font-serif-cn text-sm leading-7 text-[#1F2D27]/90 whitespace-pre-line border-l-2 border-[#4F9474]/60 pl-4 select-text">
					{currentTrack.lyrics}
				</div>
			</div>
		</div>
	{/if}

	<!-- Bottom Slim Playback Control Bar -->
	<footer class="pointer-events-none fixed bottom-3 md:bottom-4 inset-x-0 z-30 px-3 md:px-6 flex justify-center">
		<div class="pointer-events-auto glass-card w-full max-w-[980px] rounded-2xl md:rounded-full px-3.5 md:px-4 py-2 flex flex-col md:flex-row items-center gap-2 md:gap-3 shadow-lg">
			<!-- Desktop 5-track quick selector -->
			<div class="hidden md:flex items-center gap-1 shrink-0">
				{#each album.tracks as track, idx}
					{@const active = idx === trackIndex}
					<button
						type="button"
						data-album-play-control
						onclick={() => handleSelectTrack(idx)}
						class="px-2.5 py-1 rounded-full text-xs whitespace-nowrap transition
						{active
							? 'bg-[#4F9474]/18 text-[#2E5E48] border border-[#4F9474]/50 font-semibold'
							: 'text-[#36423C] hover:text-[#1F2D27] hover:bg-black/5 border border-transparent'}"
					>
						{track.no.toString().padStart(2, "0")} {track.title}
					</button>
				{/each}
			</div>

			<div class="hidden md:block w-px h-5 bg-[#36423C]/12 shrink-0"></div>

			<!-- Transport + Progress + Loop -->
			<div class="w-full flex items-center gap-2.5 min-w-0">
				<div class="flex items-center gap-1 shrink-0">
					<button
						type="button"
						data-album-play-control
						onclick={handlePrev}
						aria-label="上一首"
						class="w-7 h-7 rounded-full flex items-center justify-center text-[#36423C] hover:text-[#2E5E48] hover:bg-black/5 transition"
					>
						<Icon icon="material-symbols:skip-previous-rounded" class="text-lg" />
					</button>
					<button
						type="button"
						data-album-play-control
						onclick={handlePlayToggle}
						aria-label={resumePending ? "继续播放" : playing ? "暂停" : "播放"}
						class="relative w-8 h-8 rounded-full flex items-center justify-center bg-[#4F9474] text-white hover:bg-[#3E7E60] transition shadow-sm"
					>
						{#if resumePending}
							<span class="pointer-events-none absolute inset-0 rounded-full ring-2 ring-[#4F9474] animate-ping opacity-75"></span>
						{/if}
						<Icon
							icon={playing
								? "material-symbols:pause-rounded"
								: "material-symbols:play-arrow-rounded"}
							class="text-lg"
						/>
					</button>
					<button
						type="button"
						data-album-play-control
						onclick={handleNext}
						aria-label="下一首"
						class="w-7 h-7 rounded-full flex items-center justify-center text-[#36423C] hover:text-[#2E5E48] hover:bg-black/5 transition"
					>
						<Icon icon="material-symbols:skip-next-rounded" class="text-lg" />
					</button>
				</div>

				<!-- Mobile current track label -->
				<span class="md:hidden text-xs font-semibold text-[#2E5E48] truncate max-w-[4.5rem] shrink-0">
					{currentTrack.title}
				</span>

				<!-- Seekable Progress Bar -->
				<div class="flex-1 flex items-center gap-2 min-w-0">
					<div class="relative flex-1 h-4 flex items-center">
						<div class="w-full h-1.5 rounded-full bg-[#36423C]/12 overflow-hidden">
							<div
								class="h-full rounded-full bg-[#4F9474] transition-[width] duration-75"
								style={`width: ${progressPct}%;`}
							></div>
						</div>
						<input
							type="range"
							min="0"
							max="100"
							step="0.1"
							value={progressPct}
							oninput={handleSeekInput}
							onchange={handleSeekCommit}
							aria-label="播放进度"
							class="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
						/>
					</div>
					<span class="text-[11px] font-mono-lcd text-[#566860] shrink-0 tabular-nums">
						{formatDuration(seeking ? seekPreviewTime : currentTime)} / {formatDuration(duration)}
					</span>
				</div>

				<!-- Loop Toggle -->
				<button
					type="button"
					onclick={handleToggleLoop}
					aria-label={loopMode === "one" ? "切换为列表循环" : "切换为单曲循环"}
					title={loopMode === "one" ? "单曲循环" : "列表循环"}
					class="px-2 py-0.5 rounded-full text-[11px] font-mono-lcd border transition shrink-0
					{loopMode === 'one'
						? 'border-[#4F9474] text-[#2E5E48] bg-[#4F9474]/15 font-semibold'
						: 'border-[#36423C]/20 text-[#566860] hover:text-[#1F2D27]'}"
				>
					{loopMode === "one" ? "RPT1" : "ALL"}
				</button>
			</div>
		</div>
	</footer>

	<!-- Mist-White Upward Curtain Transition on Enter Blog -->
	<div
		class="fixed inset-0 z-50 bg-[#F4F7F5] pointer-events-none transition-transform duration-500 ease-in-out {exiting
			? 'translate-y-0'
			: 'translate-y-full'}"
		aria-hidden="true"
	></div>
</div>

<style>
	.glass-card {
		background: rgba(255, 255, 255, 0.78);
		backdrop-filter: blur(12px);
		border: 1px solid rgba(54, 66, 60, 0.14);
	}

	.cta-pill {
		background: rgba(255, 255, 255, 0.84);
		backdrop-filter: blur(10px);
		overflow: hidden;
	}
	.cta-pill.cta-in {
		animation: ctaAppear 0.7s ease-out 0.35s both;
	}
	@keyframes ctaAppear {
		from {
			opacity: 0;
			transform: translateY(-6px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}
	.cta-pill:hover {
		transform: translateY(-2px);
		box-shadow: 0 6px 20px rgba(79, 148, 116, 0.25);
	}
	.cta-border {
		position: absolute;
		inset: 0;
		padding: 1.5px;
		border-radius: 9999px;
		background: conic-gradient(
			from var(--cta-angle, 0deg),
			#4f9474,
			#a8d5bf,
			transparent 45%,
			#4f9474 80%,
			#a8d5bf
		);
		-webkit-mask:
			linear-gradient(#fff 0 0) content-box,
			linear-gradient(#fff 0 0);
		-webkit-mask-composite: xor;
		mask-composite: exclude;
		animation: ctaSpin 5s linear infinite;
	}
	@property --cta-angle {
		syntax: "<angle>";
		initial-value: 0deg;
		inherits: false;
	}
	@keyframes ctaSpin {
		to {
			--cta-angle: 360deg;
		}
	}
	.cta-sheen {
		position: absolute;
		inset: 0;
		background: linear-gradient(
			110deg,
			transparent 30%,
			rgba(255, 255, 255, 0.65) 50%,
			transparent 70%
		);
		transform: translateX(-120%);
		animation: ctaFlash 1.1s ease-out 0.8s forwards;
	}
	@keyframes ctaFlash {
		to {
			transform: translateX(120%);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.cta-border,
		.cta-sheen {
			animation: none;
		}
		.cta-pill.cta-in {
			animation: none;
			opacity: 1;
		}
	}
</style>
