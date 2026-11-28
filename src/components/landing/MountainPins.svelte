<script lang="ts">
import type { Track } from "@/data/album";

interface Props {
	tracks: Track[];
	activeIndex: number;
	playing: boolean;
	introReady: boolean;
	onSelect: (index: number) => void;
}

let { tracks, activeIndex, playing, introReady, onSelect }: Props = $props();

let rippleIndex = $state<number | null>(null);
let rippleTimer: ReturnType<typeof setTimeout> | null = null;

function handlePinClick(idx: number) {
	rippleIndex = idx;
	if (rippleTimer) clearTimeout(rippleTimer);
	rippleTimer = setTimeout(() => {
		rippleIndex = null;
	}, 750);
	onSelect(idx);
}

// Deterministic pseudo-random ridge generator matching the back-cover ink mountain aesthetic
function buildRidgePoints(
	seed: number,
	baseY: number,
	peaks: { x: number; h: number; w: number }[],
): string {
	const pts: string[] = [];
	const steps = 160;
	for (let i = 0; i <= steps; i++) {
		const x = (i / steps) * 1600;
		let y = baseY;
		for (const p of peaks) {
			const dx = (x - p.x) / p.w;
			const falloff = Math.exp(-dx * dx * 2.2);
			y -= p.h * falloff;
		}
		const n1 = Math.sin(i * 0.45 + seed * 3.1) * 7;
		const n2 = Math.cos(i * 1.15 + seed * 1.7) * 4;
		const n3 = Math.sin(i * 2.6 + seed * 5.3) * 2.2;
		y += n1 + n2 + n3;
		pts.push(`${x.toFixed(1)},${Math.max(24, Math.min(256, y)).toFixed(1)}`);
	}
	return pts.join(" ");
}

const pinLayout = [
	{ xPct: 14, xSvg: 224, peakY: 148, labelY: 54 },
	{ xPct: 33, xSvg: 528, peakY: 136, labelY: 26 },
	{ xPct: 50, xSvg: 800, peakY: 184, labelY: 86 },
	{ xPct: 66, xSvg: 1056, peakY: 162, labelY: 64 },
	{ xPct: 82, xSvg: 1312, peakY: 130, labelY: 34 },
];

const backRidge = buildRidgePoints(1.2, 206, [
	{ x: 180, h: 64, w: 140 },
	{ x: 540, h: 86, w: 170 },
	{ x: 1030, h: 72, w: 165 },
	{ x: 1380, h: 92, w: 170 },
]);

const midRidge = buildRidgePoints(2.7, 218, [
	{ x: 240, h: 76, w: 150 },
	{ x: 528, h: 92, w: 145 },
	{ x: 820, h: 42, w: 140 },
	{ x: 1060, h: 68, w: 135 },
	{ x: 1320, h: 98, w: 160 },
]);

const frontRidge = buildRidgePoints(4.4, 228, [
	{ x: 224, h: 82, w: 130 },
	{ x: 528, h: 94, w: 130 },
	{ x: 800, h: 46, w: 110 },
	{ x: 1056, h: 68, w: 120 },
	{ x: 1312, h: 100, w: 140 },
]);
</script>

<div class="w-full overflow-x-auto md:overflow-x-visible hide-scrollbar">
	<div class="relative min-w-[900px] md:min-w-0 w-full h-[220px] md:h-[250px] select-none">
		<!-- SVG Mountain Ridges -->
		<svg
			viewBox="0 0 1600 260"
			preserveAspectRatio="none"
			class="w-full h-full block"
			aria-hidden="true"
		>
			<!-- Back layer -->
			<polygon
				points={`0,260 ${backRidge} 1600,260`}
				fill="#DCE6E0"
				fill-opacity="0.72"
			/>
			<polyline
				points={backRidge}
				fill="none"
				stroke="rgba(30,43,38,0.45)"
				stroke-width="1.5"
				class="ridge-draw {introReady ? 'drawn' : ''}"
			/>

			<!-- Middle layer -->
			<polygon
				points={`0,260 ${midRidge} 1600,260`}
				fill="#E4ECE7"
				fill-opacity="0.88"
			/>
			<polyline
				points={midRidge}
				fill="none"
				stroke="rgba(30,43,38,0.55)"
				stroke-width="1.6"
				class="ridge-draw ridge-delay {introReady ? 'drawn' : ''}"
			/>

			<!-- Foreground layer -->
			<polygon
				points={`0,260 ${frontRidge} 1600,260`}
				fill="#EDF1EA"
			/>
			<polyline
				points={frontRidge}
				fill="none"
				stroke="#1E2B26"
				stroke-width="2"
				class="ridge-draw ridge-delay-2 {introReady ? 'drawn' : ''}"
			/>
		</svg>

		<!-- 5 Track Pins -->
		{#each tracks as track, idx}
			{@const pos = pinLayout[idx] ?? pinLayout[0]}
			{@const isActive = idx === activeIndex}
			{@const lineTop = pos.labelY + 26}
			{@const lineHeight = Math.max(24, pos.peakY - lineTop)}
			<button
				type="button"
				data-album-play-control
				onclick={() => handlePinClick(idx)}
				aria-label={`播放 Track.${track.no} ${track.title}`}
				style={`left: ${pos.xPct}%; top: ${pos.labelY}px; --pin-delay: ${1.35 + idx * 0.09}s;`}
				class="pin-item group absolute -translate-x-1/2 flex flex-col items-center cursor-pointer focus:outline-none {introReady
					? 'pin-visible'
					: 'pin-hidden'}"
			>
				<!-- Label -->
				<span
					class="pin-label px-2.5 py-0.5 rounded-full text-[12px] md:text-[13px] tracking-[0.16em] font-light whitespace-nowrap transition-all duration-300
					{isActive
						? 'text-[#9FF2C8] bg-[#1E2B26]/85 border border-[#5FA383]/60 shadow-[0_0_16px_rgba(95,163,131,0.45)]'
						: 'text-[#EDF1EA]/90 bg-[#0F1A16]/65 border border-[#A8D5BF]/25 group-hover:text-[#9FF2C8] group-hover:border-[#5FA383]/60'}"
				>
					Track.{track.no} {track.title}
				</span>

				<!-- Top dot + active pulse + click ink ripple -->
				<span class="relative mt-2 flex items-center justify-center">
					{#if isActive}
						<span
							class="absolute w-5 h-5 rounded-full border border-[#5FA383] {playing
								? 'animate-ping'
								: 'opacity-70'}"
						></span>
					{/if}
					{#if rippleIndex === idx}
						<span class="ink-ripple absolute w-4 h-4 rounded-full border-2 border-[#5FA383]"></span>
					{/if}
					<span
						class="relative w-2.5 h-2.5 rounded-full transition-colors duration-300 border
						{isActive
							? 'bg-[#5FA383] border-[#9FF2C8] shadow-[0_0_10px_#5FA383]'
							: 'bg-[#EDF1EA] border-[#1E2B26] group-hover:bg-[#9FF2C8]'}"
					></span>
				</span>

				<!-- Vertical dashed stem down to mountain peak -->
				<svg
					width="2"
					height={lineHeight}
					viewBox={`0 0 2 ${lineHeight}`}
					class="overflow-visible pointer-events-none"
					aria-hidden="true"
				>
					<line
						x1="1"
						y1="0"
						x2="1"
						y2={lineHeight}
						stroke={isActive ? "#5FA383" : "rgba(237,241,234,0.75)"}
						stroke-width="1.5"
						stroke-dasharray="3 4"
						class="pin-stem"
					/>
				</svg>
			</button>
		{/each}
	</div>
</div>

<style>
	.hide-scrollbar {
		scrollbar-width: none;
		-ms-overflow-style: none;
	}
	.hide-scrollbar::-webkit-scrollbar {
		display: none;
	}

	.ridge-draw {
		stroke-dasharray: 2400;
		stroke-dashoffset: 2400;
		transition: stroke-dashoffset 1.2s cubic-bezier(0.22, 1, 0.36, 1) 1s;
	}
	.ridge-delay {
		transition-delay: 1.15s;
	}
	.ridge-delay-2 {
		transition-delay: 1.3s;
	}
	.ridge-draw.drawn {
		stroke-dashoffset: 0;
	}

	.pin-hidden {
		opacity: 0;
		transform: translate(-50%, -20px);
	}
	.pin-visible {
		animation: pinDrop 0.55s cubic-bezier(0.2, 1.4, 0.4, 1) var(--pin-delay, 1.35s)
			both;
	}

	@keyframes pinDrop {
		0% {
			opacity: 0;
			transform: translate(-50%, -22px);
		}
		100% {
			opacity: 1;
			transform: translate(-50%, 0);
		}
	}

	.pin-item:hover .pin-label {
		transform: translateY(-4px);
	}

	.pin-item:hover .pin-stem {
		animation: dashFlow 0.7s linear infinite;
	}

	@keyframes dashFlow {
		from {
			stroke-dashoffset: 14;
		}
		to {
			stroke-dashoffset: 0;
		}
	}

	.ink-ripple {
		animation: inkWave 0.7s ease-out forwards;
	}

	@keyframes inkWave {
		0% {
			transform: scale(1);
			opacity: 0.9;
		}
		100% {
			transform: scale(4.2);
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.ridge-draw {
			stroke-dashoffset: 0;
			transition: none;
		}
		.pin-visible {
			animation: none;
			opacity: 1;
			transform: translate(-50%, 0);
		}
		.pin-item:hover .pin-stem {
			animation: none;
		}
	}
</style>
