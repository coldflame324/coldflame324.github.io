<script lang="ts">
import Icon from "@iconify/svelte";
import { onDestroy, onMount } from "svelte";
import {
	type AlbumSceneHandle,
	type HitTarget,
	createAlbumScene,
} from "@/components/album/scene";
import { album } from "@/data/album";
import { getAlbumPlayer } from "@/scripts/album-player";

const player = getAlbumPlayer();

let stageEl: HTMLDivElement | undefined;
let sceneHandle: AlbumSceneHandle | null = null;

let playing = $state(player.playing);
let lidOpen = $state(false);
let webglFailed = $state(false);

function syncFromPlayer() {
	playing = player.playing;
	if (playing && lidOpen) {
		lidOpen = false;
		sceneHandle?.setLidOpen(false);
	}
}

function handleToggleLid() {
	player.playClickSfx("eject");
	lidOpen = !lidOpen;
	sceneHandle?.setLidOpen(lidOpen);
	if (lidOpen && player.playing) {
		player.pause();
	}
}

function handlePlayToggle() {
	player.playClickSfx("button");
	if (!player.playing && lidOpen) {
		lidOpen = false;
		sceneHandle?.setLidOpen(false);
	}
	player.toggle();
}

function handleHit(target: HitTarget) {
	switch (target) {
		case "btn-eject":
			sceneHandle?.triggerButtonPress("btn-eject");
			handleToggleLid();
			break;
		case "btn-prev":
			sceneHandle?.triggerButtonPress("btn-prev");
			player.playClickSfx("button");
			if (lidOpen) {
				lidOpen = false;
				sceneHandle?.setLidOpen(false);
			}
			player.prev();
			break;
		case "btn-play":
			sceneHandle?.triggerButtonPress("btn-play");
			handlePlayToggle();
			break;
		case "btn-next":
			sceneHandle?.triggerButtonPress("btn-next");
			player.playClickSfx("button");
			if (lidOpen) {
				lidOpen = false;
				sceneHandle?.setLidOpen(false);
			}
			player.next();
			break;
		case "btn-loop":
			sceneHandle?.triggerButtonPress("btn-loop");
			player.playClickSfx("button");
			player.toggleLoop();
			break;
		case "lid":
			handleToggleLid();
			break;
		case "disc":
			handlePlayToggle();
			break;
	}
}

function handleVolumeDrag(delta: number) {
	player.setVolume(player.volume + delta);
	sceneHandle?.showVolumeHud(player.volume);
}

let unsubs: (() => void)[] = [];
let resizeObserver: ResizeObserver | null = null;
let intersectionObserver: IntersectionObserver | null = null;

function cleanup() {
	for (const off of unsubs) off();
	unsubs = [];
	resizeObserver?.disconnect();
	resizeObserver = null;
	intersectionObserver?.disconnect();
	intersectionObserver = null;
	sceneHandle?.dispose();
	sceneHandle = null;
}

onMount(async () => {
	unsubs.push(
		player.on("state", syncFromPlayer),
		player.on("track", syncFromPlayer),
	);
	syncFromPlayer();

	if (!stageEl) return;

	if (typeof WebGL2RenderingContext === "undefined") {
		webglFailed = true;
		return;
	}

	try {
		sceneHandle = await createAlbumScene(stageEl, album.disc, {
			onHit: handleHit,
			onVolumeDrag: handleVolumeDrag,
			getState: () => ({
				playing: player.playing,
				trackNo: player.currentTrack?.no ?? 1,
				trackTitle: player.currentTrack?.title ?? album.title,
				vocal: album.vocal,
				albumTitle: album.title,
				time: player.getTime(),
				volume: player.volume,
				loop: player.loop,
				analyser: player.getAnalyser(),
			}),
		});
	} catch {
		webglFailed = true;
		return;
	}

	resizeObserver = new ResizeObserver(() => {
		sceneHandle?.resize();
	});
	resizeObserver.observe(stageEl);

	intersectionObserver = new IntersectionObserver(
		(entries) => {
			const visible = entries[0]?.isIntersecting ?? true;
			sceneHandle?.setPaused(!visible);
		},
		{ threshold: 0.05 },
	);
	intersectionObserver.observe(stageEl);
});

onDestroy(() => {
	cleanup();
});
</script>

<div class="relative w-full h-full flex items-center justify-center select-none">
	{#if webglFailed}
		<div class="relative z-10 flex flex-col items-center justify-center gap-3 p-6">
			<img
				src={album.cover}
				alt={album.title}
				class="w-44 h-44 md:w-56 md:h-56 rounded-2xl object-cover shadow-lg border-2 border-[#1E2B26]"
			/>
			<button
				type="button"
				data-album-play-control
				onclick={handlePlayToggle}
				aria-label={playing ? "暂停" : "播放"}
				class="flex items-center gap-2 px-5 py-2 rounded-full bg-[#5FA383] text-[#1E2B26] font-bold border-2 border-[#1E2B26] shadow-[3px_3px_0_#1E2B26] active:translate-y-0.5 transition"
			>
				<Icon
					icon={playing
						? "material-symbols:pause-rounded"
						: "material-symbols:play-arrow-rounded"}
					class="text-xl"
				/>
				<span>{playing ? "暂停" : "播放专辑"}</span>
			</button>
		</div>
	{:else}
		<div
			bind:this={stageEl}
			data-album-play-control
			class="relative z-10 w-full h-full"
			aria-label="3D 动漫木质 CD 机，可拖拽旋转视角并点击机身按键"
		></div>
	{/if}
</div>
