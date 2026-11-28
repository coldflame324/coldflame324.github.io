<script lang="ts">
import Icon from "@iconify/svelte";
import { onDestroy, onMount } from "svelte";
import CdStage from "@/components/album/CdStage.svelte";
import {
	type ParticleEngine,
	createLandingParticles,
} from "@/components/landing/LandingParticles";
import MountainPins from "@/components/landing/MountainPins.svelte";
import { album } from "@/data/album";
import {
	type LoopMode,
	formatDuration,
	getAlbumPlayer,
} from "@/scripts/album-player";

const chibiCover = "/album/guanshanbei/cover-chibi.webp";
const titleChars = ["观", "山", "杯"];

let player: ReturnType<typeof getAlbumPlayer> | null = null;
let particleEngine: ParticleEngine | null = null;
let particleCanvas: HTMLCanvasElement | undefined;

let introReady = $state(false);
let exiting = $state(false);

let trackIndex = $state(0);
let playing = $state(false);
let resumePending = $state(false);
let currentTime = $state(0);
let duration = $state(album.tracks[0]?.duration ?? 192);
let loopMode = $state<LoopMode>("all");

// Lyric marquee state (gentle cycling while playing, not time-synced)
let lyricLineIndex = $state(0);
let lyricFading = $state(false);

// Pointer parallax + cursor glow
let pointerFine = $state(false);
let cursorX = $state(-400);
let cursorY = $state(-400);
let normX = 0;
let normY = 0;
let smoothX = $state(0);
let smoothY = $state(0);
let haloScale = $state(1);
let haloBrightness = $state(0.65);

let unsubs: (() => void)[] = [];
let lyricInterval: ReturnType<typeof setInterval> | null = null;
let animRaf = 0;
let freqBuf: Uint8Array<ArrayBuffer> | null = null;
let seeking = false;
let seekPreviewTime = 0;

const currentTrack = $derived(album.tracks[trackIndex] ?? album.tracks[0]);
const lyricLines = $derived(
	currentTrack.lyrics
		.split("\n")
		.map((l) => l.trim())
		.filter((l) => l.length > 0),
);
const activeLyric = $derived(
	lyricLines[lyricLineIndex % Math.max(1, lyricLines.length)] ?? "",
);
const progressPct = $derived(
	duration > 0
		? Math.min(100, Math.max(0, ((seeking ? seekPreviewTime : currentTime) / duration) * 100))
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
	if (prevTrack !== trackIndex) {
		lyricLineIndex = 0;
	}
}

function handleSelectTrack(idx: number) {
	if (!player) return;
	player.playClickSfx("button");
	lyricLineIndex = 0;
	player.play(idx);
}

function handleTogglePlay() {
	if (!player) return;
	player.playClickSfx("button");
	player.toggle();
}

function handlePrev() {
	if (!player) return;
	player.playClickSfx("button");
	player.prev();
}

function handleNext() {
	if (!player) return;
	player.playClickSfx("button");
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

function handleStagePointerDown(e: PointerEvent) {
	const target = e.target as HTMLElement | null;
	if (
		target?.closest(
			"button, a, input, [data-album-play-control], canvas.three-stage",
		)
	) {
		return;
	}
	particleEngine?.burst(e.clientX, e.clientY);
}

onMount(() => {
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

	// Fade out intro veil and start intro choreography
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

	if (particleCanvas) {
		particleEngine = createLandingParticles(particleCanvas);
	}

	const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
	pointerFine =
		!reduced && window.matchMedia("(pointer: fine)").matches;

	const onPointerMove = (e: PointerEvent) => {
		if (!pointerFine) return;
		normX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
		normY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
		cursorX = e.clientX;
		cursorY = e.clientY;
	};
	window.addEventListener("pointermove", onPointerMove, { passive: true });

	// Gentle lyric line rotation every 3.6s while playing
	lyricInterval = setInterval(() => {
		if (!player?.playing || lyricLines.length <= 1) return;
		lyricFading = true;
		setTimeout(() => {
			lyricLineIndex = (lyricLineIndex + 1) % lyricLines.length;
			lyricFading = false;
		}, 260);
	}, 3600);

	// Parallax + audio RMS halo loop
	let t0 = performance.now();
	const loop = (now: number) => {
		animRaf = requestAnimationFrame(loop);
		if (document.hidden) return;

		if (pointerFine) {
			smoothX += (normX - smoothX) * 0.08;
			smoothY += (normY - smoothY) * 0.08;
		}

		let rms = 0;
		const analyser = player?.getAnalyser() ?? null;
		if (analyser && player?.playing) {
			if (!freqBuf || freqBuf.length !== analyser.frequencyBinCount) {
				freqBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
			}
			analyser.getByteFrequencyData(freqBuf);
			let sum = 0;
			const len = Math.min(20, freqBuf.length);
			for (let i = 0; i < len; i++) {
				const v = freqBuf[i] / 255;
				sum += v * v;
			}
			rms = Math.sqrt(sum / Math.max(1, len));
		} else {
			const sec = (now - t0) / 1000;
			rms = (Math.sin(sec * 1.4) + 1) * 0.14;
		}

		if (!reduced) {
			haloScale = 1 + rms * 0.22;
			haloBrightness = 0.55 + rms * 0.45;
		}
		particleEngine?.setRms(rms, Boolean(player?.playing));
	};
	animRaf = requestAnimationFrame(loop);

	return () => {
		window.removeEventListener("pointermove", onPointerMove);
	};
});

onDestroy(() => {
	for (const off of unsubs) off();
	unsubs = [];
	if (lyricInterval) clearInterval(lyricInterval);
	cancelAnimationFrame(animRaf);
	particleEngine?.destroy();
	particleEngine = null;
});
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	onpointerdown={handleStagePointerDown}
	class="relative min-h-screen w-full flex flex-col justify-between overflow-hidden"
>
	<!-- Fullscreen Snow-dust / Mist Particle Canvas -->
	<canvas
		bind:this={particleCanvas}
		class="pointer-events-none fixed inset-0 z-10"
		aria-hidden="true"
	></canvas>

	<!-- Custom Cursor Emerald Glow (pointer: fine only) -->
	{#if pointerFine}
		<div
			class="cursor-glow pointer-events-none fixed z-20 rounded-full"
			style={`transform: translate3d(${cursorX - 160}px, ${cursorY - 160}px, 0);`}
			aria-hidden="true"
		></div>
	{/if}

	<!-- Background Light Streaks SVG (cover scratch-light motif) -->
	<svg
		viewBox="0 0 1440 900"
		preserveAspectRatio="xMidYMid slice"
		class="pointer-events-none fixed inset-0 w-full h-full z-0"
		style={`transform: translate3d(${(smoothX * -6).toFixed(1)}px, ${(smoothY * -6).toFixed(1)}px, 0);`}
		aria-hidden="true"
	>
		<g
			fill="none"
			stroke="rgba(220,240,230,0.7)"
			stroke-linecap="round"
			class="streaks-group {introReady ? 'streaks-in' : ''}"
		>
			<path d="M 110,-20 Q 340,210 260,520" stroke-width="1.4" opacity="0.48" />
			<path d="M 290,-30 Q 430,190 610,430" stroke-width="1.1" opacity="0.36" />
			<path d="M 520,20 Q 310,270 150,490" stroke-width="1.3" opacity="0.42" />
			<path d="M 790,-10 Q 980,220 1240,390" stroke-width="1.1" opacity="0.32" />
			<path d="M 1340,40 Q 1080,290 920,560" stroke-width="1.4" opacity="0.4" />
			<path d="M 60,420 Q 380,530 680,460" stroke-width="1.0" opacity="0.3" />
			<path d="M 880,120 Q 740,380 510,640" stroke-width="1.0" opacity="0.28" />
		</g>
	</svg>

	<!-- Left & Right Vertical Bars (Desktop, echoing back cover) -->
	<aside
		class="hidden md:flex fixed left-0 top-0 h-[58vh] w-[56px] z-20 flex-col items-center pt-8 pointer-events-none vertical-bar-left"
		aria-hidden="true"
	>
		<span class="font-serif-cn text-[18px] tracking-[0.45em] text-[#EDF1EA]/90 vertical-text">
			观山杯
		</span>
	</aside>

	<aside
		class="hidden md:flex fixed right-0 bottom-0 h-[54vh] w-[56px] z-20 flex-col items-center justify-end pb-8 pointer-events-none vertical-bar-right"
		aria-hidden="true"
	>
		<span class="font-serif-cn text-[17px] tracking-[0.45em] text-[#EDF1EA]/90 vertical-text">
			诗岸演唱
		</span>
	</aside>

	<!-- Top Bar -->
	<header class="relative z-30 w-full max-w-[1280px] mx-auto px-5 md:px-20 pt-5 md:pt-7 flex items-center justify-between">
		<div class="flex flex-col">
			<span class="text-sm md:text-base font-medium tracking-wider text-[#EDF1EA]">
				篝火边，冷饮摊
			</span>
			<span class="text-[11px] text-[#A8D5BF]/80 tracking-wide">
				寒火的个人博客
			</span>
		</div>

		<a
			href="/blog/"
			onclick={handleEnterBlog}
			class="cta-pill group relative inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-medium text-[#EDF1EA] transition-all duration-300 {introReady
				? 'cta-in'
				: 'opacity-0'}"
		>
			<span class="cta-border" aria-hidden="true"></span>
			<span class="relative z-10 flex items-center gap-2">
				<span>进入博客</span>
				<span class="inline-block transition-transform duration-300 group-hover:translate-x-1">→</span>
			</span>
			<span class="cta-sheen" aria-hidden="true"></span>
		</a>
	</header>

	<!-- Center Two-Column Hero (Chibi Cover + 3D CD Stage) -->
	<main class="relative z-20 w-full max-w-[1260px] mx-auto px-5 md:px-20 pt-4 pb-2 flex-1 flex flex-col justify-center">
		<div class="flex flex-col lg:flex-row items-center gap-6 lg:gap-8">
			<!-- Left (~44%): Chibi Cover Hero + Title -->
			<div class="w-full lg:w-[44%] flex flex-col items-center text-center">
				<div
					class="relative flex items-center justify-center w-[78vw] max-w-[420px] md:max-w-[460px] aspect-square"
					style="perspective: 900px;"
				>
					<!-- Audio-reactive emerald halo -->
					<div
						class="pointer-events-none absolute inset-4 rounded-full blur-2xl transition-transform duration-150"
						style={`background: radial-gradient(circle, rgba(95,163,131,0.52) 0%, rgba(159,242,200,0.2) 45%, transparent 72%); transform: scale(${haloScale.toFixed(3)}); opacity: ${haloBrightness.toFixed(3)};`}
						aria-hidden="true"
					></div>

					<!-- Chibi Cover Frame -->
					<div
						class="cover-float relative w-full h-full flex items-center justify-center"
						style={`transform: rotateX(${(-smoothY * 8).toFixed(2)}deg) rotateY(${(smoothX * 8).toFixed(2)}deg);`}
					>
						<div
							class="cover-reveal relative w-[90%] h-[90%] rounded-[28px] overflow-hidden {introReady
								? 'revealed'
								: ''}"
						>
							<img
								src={chibiCover}
								alt="观山杯 Q 版专辑封面"
								class="cover-mask w-full h-full object-cover select-none"
								draggable="false"
							/>
							<div class="cover-sheen pointer-events-none absolute inset-0" aria-hidden="true"></div>
						</div>
					</div>
				</div>

				<!-- Title & Credits -->
				<div class="mt-2 md:mt-3 flex flex-col items-center">
					<h1
						class="font-serif-cn font-semibold text-[#EDF1EA] flex items-center justify-center leading-none"
						style="font-size: clamp(44px, 6.2vw, 88px); letter-spacing: 0.28em; margin-right: -0.28em;"
					>
						{#each titleChars as ch, i}
							<span
								class="title-char inline-block {introReady ? 'char-in' : ''}"
								style={`--char-delay: ${0.85 + i * 0.14}s;`}
							>
								{ch}
							</span>
						{/each}
					</h1>
					<p class="mt-3 text-xs md:text-sm tracking-[0.22em] text-[#A8D5BF]">
						{album.artist} 作品 · {album.vocal} 演唱
					</p>
					<p class="mt-1.5 text-xs font-mono-lcd text-[#9FF2C8]/90 tracking-wider">
						Track.{currentTrack.no} {currentTrack.title} · {formatDuration(currentTime)} / {formatDuration(duration)}
					</p>
				</div>
			</div>

			<!-- Right (~56%): Interactive 3D Cel-Shaded CD Player -->
			<div class="w-full lg:w-[56%] flex flex-col items-center">
				<div class="w-full h-[300px] md:h-[min(62vh,560px)] relative">
					<CdStage />
				</div>
				<p class="inline-block px-3 py-1 rounded-full bg-[#0F1A16]/70 backdrop-blur-sm border border-[#A8D5BF]/20 text-[11px] text-[#EDF1EA]/85 tracking-wider mt-1 text-center">
					点击机身按键或光盘互动 · 拖拽旋转视角 · 上下拖旋钮调音量
				</p>
			</div>
		</div>

		<!-- Lyrics Marquee + Glass Control Capsule -->
		<div class="mt-4 md:mt-5 flex flex-col items-center gap-3 z-30">
			<!-- Lyrics Marquee -->
			<div class="flex flex-col items-center text-center max-w-2xl px-4 min-h-[3.25rem] justify-center">
				<span class="text-[10px] tracking-[0.3em] text-[#EDF1EA]/75 uppercase mb-1 drop-shadow-[0_1px_4px_rgba(7,12,10,0.85)]">
					歌词
				</span>
				<p
					class="font-serif-cn text-sm md:text-base text-[#EDF1EA] tracking-wider drop-shadow-[0_1px_6px_rgba(7,12,10,0.9)] transition-opacity duration-300 {lyricFading
						? 'opacity-0'
						: 'opacity-100'}"
				>
					{activeLyric}
				</p>
			</div>

			<!-- Glass Playback Control Pill -->
			<div
				class="w-full max-w-[560px] rounded-full px-4 py-2.5 backdrop-blur-md flex items-center gap-3 shadow-lg"
				style="background: rgba(15, 26, 22, 0.62); border: 1px solid rgba(168, 213, 191, 0.35);"
			>
				<div class="flex items-center gap-1 shrink-0">
					<button
						type="button"
						data-album-play-control
						onclick={handlePrev}
						aria-label="上一首"
						class="w-8 h-8 rounded-full flex items-center justify-center text-[#EDF1EA]/85 hover:text-[#9FF2C8] hover:bg-white/10 transition"
					>
						<Icon icon="material-symbols:skip-previous-rounded" class="text-xl" />
					</button>
					<button
						type="button"
						data-album-play-control
						onclick={handleTogglePlay}
						aria-label={resumePending ? "继续播放" : playing ? "暂停" : "播放"}
						class="relative w-9 h-9 rounded-full flex items-center justify-center bg-[#5FA383] text-[#070C0A] hover:bg-[#9FF2C8] transition shadow"
					>
						{#if resumePending}
							<span class="pointer-events-none absolute inset-0 rounded-full ring-2 ring-[#9FF2C8] animate-ping opacity-75"></span>
						{/if}
						<Icon
							icon={playing
								? "material-symbols:pause-rounded"
								: "material-symbols:play-arrow-rounded"}
							class="text-xl"
						/>
					</button>
					<button
						type="button"
						data-album-play-control
						onclick={handleNext}
						aria-label="下一首"
						class="w-8 h-8 rounded-full flex items-center justify-center text-[#EDF1EA]/85 hover:text-[#9FF2C8] hover:bg-white/10 transition"
					>
						<Icon icon="material-symbols:skip-next-rounded" class="text-xl" />
					</button>
				</div>

				<!-- Seekable Progress Bar -->
				<div class="flex-1 flex items-center gap-2.5 min-w-0">
					<div class="relative flex-1 h-4 flex items-center">
						<div class="w-full h-1.5 rounded-full bg-[#EDF1EA]/15 overflow-hidden">
							<div
								class="h-full rounded-full bg-[#5FA383] transition-[width] duration-75"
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
					<span class="text-[11px] font-mono-lcd text-[#A8D5BF] shrink-0 tabular-nums">
						{formatDuration(seeking ? seekPreviewTime : currentTime)} / {formatDuration(duration)}
					</span>
				</div>

				<!-- Loop Toggle -->
				<button
					type="button"
					onclick={handleToggleLoop}
					aria-label={loopMode === "one" ? "切换为列表循环" : "切换为单曲循环"}
					title={loopMode === "one" ? "单曲循环" : "列表循环"}
					class="px-2 py-1 rounded-full text-[11px] font-mono-lcd border transition shrink-0
					{loopMode === 'one'
						? 'border-[#9FF2C8]/70 text-[#9FF2C8] bg-[#5FA383]/25'
						: 'border-[#A8D5BF]/30 text-[#EDF1EA]/75 hover:text-[#9FF2C8]'}"
				>
					{loopMode === "one" ? "RPT1" : "ALL"}
				</button>
			</div>
		</div>
	</main>

	<!-- Bottom Drifting Mist Layers + Mountain Ridge & 5 Track Pins -->
	<section class="relative z-20 w-full mt-2">
		<!-- 3 Soft Drifting Mist Layers above mountains -->
		<div
			class="pointer-events-none absolute -top-20 inset-x-0 h-44 overflow-hidden z-10"
			style={`transform: translate3d(${(smoothX * 18).toFixed(1)}px, ${(smoothY * 8).toFixed(1)}px, 0);`}
			aria-hidden="true"
		>
			<div class="mist-band mist-1"></div>
			<div class="mist-band mist-2"></div>
			<div class="mist-band mist-3"></div>
		</div>

		<div
			class="relative z-20"
			style={`transform: translate3d(${(smoothX * 4).toFixed(1)}px, ${(smoothY * 2).toFixed(1)}px, 0);`}
		>
			<MountainPins
				tracks={album.tracks}
				activeIndex={trackIndex}
				{playing}
				{introReady}
				onSelect={handleSelectTrack}
			/>
		</div>

		<!-- Mobile Bottom Big CTA -->
		<div class="md:hidden relative z-30 flex justify-center pb-6 pt-2 bg-[#EDF1EA]">
			<a
				href="/blog/"
				onclick={handleEnterBlog}
				class="inline-flex items-center gap-2 px-7 py-3 rounded-full bg-[#1E2B26] text-[#EDF1EA] text-sm font-medium shadow-lg border border-[#5FA383]/60 active:scale-95 transition"
			>
				<span>进入博客</span>
				<span>→</span>
			</a>
		</div>
	</section>

	<!-- Mist-White Upward Curtain Transition on Enter Blog -->
	<div
		class="fixed inset-0 z-50 bg-[#EDF1EA] pointer-events-none transition-transform duration-500 ease-in-out {exiting
			? 'translate-y-0'
			: 'translate-y-full'}"
		aria-hidden="true"
	></div>
</div>

<style>
	.vertical-text {
		writing-mode: vertical-rl;
	}

	.vertical-bar-left {
		background: linear-gradient(
			to bottom,
			#1e2b26 0%,
			rgba(30, 43, 38, 0.82) 68%,
			rgba(30, 43, 38, 0) 100%
		);
	}

	.vertical-bar-right {
		background: linear-gradient(
			to top,
			#1e2b26 0%,
			rgba(30, 43, 38, 0.82) 68%,
			rgba(30, 43, 38, 0) 100%
		);
	}

	.cursor-glow {
		width: 320px;
		height: 320px;
		background: radial-gradient(
			circle,
			rgba(95, 163, 131, 0.24) 0%,
			rgba(159, 242, 200, 0.08) 45%,
			transparent 70%
		);
		mix-blend-mode: screen;
	}

	/* Light streaks stroke animation */
	.streaks-group path {
		stroke-dasharray: 1200;
		stroke-dashoffset: 1200;
		transition: stroke-dashoffset 1.4s cubic-bezier(0.22, 1, 0.36, 1) 0.2s;
	}
	.streaks-group.streaks-in path {
		stroke-dashoffset: 0;
	}

	/* Cover reveal + float + mask + sheen */
	.cover-reveal {
		opacity: 0;
		transform: scale(0.88);
		filter: blur(12px);
		transition:
			opacity 0.9s cubic-bezier(0.2, 1.4, 0.4, 1) 0.5s,
			transform 0.9s cubic-bezier(0.2, 1.4, 0.4, 1) 0.5s,
			filter 0.9s ease-out 0.5s;
	}
	.cover-reveal.revealed {
		opacity: 1;
		transform: scale(1);
		filter: blur(0);
	}

	.cover-float {
		animation: coverFloat 6s ease-in-out infinite;
	}
	@keyframes coverFloat {
		0%,
		100% {
			transform: translateY(-8px);
		}
		50% {
			transform: translateY(10px);
		}
	}

	.cover-mask {
		-webkit-mask-image: radial-gradient(
			closest-side circle at 50% 48%,
			#000 42%,
			rgba(0, 0, 0, 0.52) 72%,
			transparent 98%
		);
		mask-image: radial-gradient(
			closest-side circle at 50% 48%,
			#000 42%,
			rgba(0, 0, 0, 0.52) 72%,
			transparent 98%
		);
	}

	.cover-sheen {
		background: linear-gradient(
			115deg,
			transparent 30%,
			rgba(237, 241, 234, 0.22) 48%,
			rgba(159, 242, 200, 0.18) 52%,
			transparent 68%
		);
		transform: translateX(-140%);
		animation: sheenSweep 5.5s ease-in-out 1.6s infinite;
	}
	@keyframes sheenSweep {
		0%,
		65% {
			transform: translateX(-140%);
		}
		100% {
			transform: translateX(140%);
		}
	}

	/* Title stagger chars */
	.title-char {
		opacity: 0;
		transform: translateY(18px);
		filter: blur(8px);
	}
	.title-char.char-in {
		animation: charReveal 0.7s cubic-bezier(0.22, 1, 0.36, 1) var(--char-delay, 0.85s)
			forwards;
	}
	@keyframes charReveal {
		to {
			opacity: 1;
			transform: translateY(0);
			filter: blur(0);
		}
	}

	/* Mist drift bands */
	.mist-band {
		position: absolute;
		inset: 0;
		width: 140%;
		left: -20%;
		filter: blur(28px);
	}
	.mist-1 {
		background: radial-gradient(ellipse at 30% 65%, rgba(237, 241, 234, 0.34), transparent 62%);
		animation: mistDrift 40s ease-in-out infinite alternate;
	}
	.mist-2 {
		background: radial-gradient(ellipse at 68% 72%, rgba(237, 241, 234, 0.28), transparent 58%);
		animation: mistDrift 60s ease-in-out infinite alternate-reverse;
	}
	.mist-3 {
		background: radial-gradient(ellipse at 50% 80%, rgba(168, 213, 191, 0.22), transparent 65%);
		animation: mistDrift 85s ease-in-out infinite alternate;
	}
	@keyframes mistDrift {
		from {
			transform: translateX(-6%);
		}
		to {
			transform: translateX(6%);
		}
	}

	/* CTA Rotating Conic Border + Sheen */
	.cta-pill {
		background: rgba(15, 26, 22, 0.58);
		backdrop-filter: blur(10px);
		overflow: hidden;
	}
	.cta-pill.cta-in {
		animation: ctaAppear 0.7s ease-out 1.85s both;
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
		box-shadow: 0 0 24px rgba(95, 163, 131, 0.45);
	}
	.cta-border {
		position: absolute;
		inset: 0;
		padding: 1.5px;
		border-radius: 9999px;
		background: conic-gradient(
			from var(--cta-angle, 0deg),
			#5fa383,
			#9ff2c8,
			transparent 45%,
			#5fa383 80%,
			#9ff2c8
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
			rgba(237, 241, 234, 0.35) 50%,
			transparent 70%
		);
		transform: translateX(-120%);
		animation: ctaFlash 1.1s ease-out 2.1s forwards;
	}
	@keyframes ctaFlash {
		to {
			transform: translateX(120%);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.streaks-group path {
			stroke-dashoffset: 0;
			transition: none;
		}
		.cover-reveal {
			opacity: 1;
			transform: none;
			filter: none;
			transition: none;
		}
		.cover-float,
		.cover-sheen,
		.mist-band,
		.cta-border,
		.cta-sheen {
			animation: none;
		}
		.title-char {
			opacity: 1;
			transform: none;
			filter: none;
			animation: none;
		}
		.cta-pill.cta-in {
			animation: none;
			opacity: 1;
		}
	}
</style>
