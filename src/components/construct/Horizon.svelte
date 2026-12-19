<script lang="ts">
	import ProunStage from "./ProunStage.svelte";
	const { ridge }: { ridge: string } = $props();
	let spatial = $state(false);
</script>

<div class="horizon">
	{#if spatial}
		<ProunStage />
	{:else}
		<svg class="poster" viewBox="0 0 800 450" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
			<defs>
				<pattern id="mesh" width="40" height="40" patternUnits="userSpaceOnUse">
					<path d="M0 40V0H40" fill="none" stroke="currentColor" opacity=".19"/>
				</pattern>
				<pattern id="screen" width="5" height="5" patternUnits="userSpaceOnUse">
					<circle cx="2" cy="2" r=".9" fill="currentColor"/>
				</pattern>
				<linearGradient id="fade">
					<stop stop-color="white" stop-opacity="0"/>
					<stop offset=".4" stop-color="white"/>
				</linearGradient>
				<mask id="draft"><rect width="800" height="450" fill="url(#fade)"/></mask>
			</defs>
			<rect width="800" height="450" fill="url(#mesh)" mask="url(#draft)"/>
			<circle cx="447" cy="188" r="154" fill="var(--heat)"/>
			<circle cx="634" cy="270" r="124" fill="url(#screen)"/>
			<g fill="none" stroke="currentColor">
				<circle cx="447" cy="188" r="173" stroke-dasharray="2 5"/>
				<ellipse cx="452" cy="187" rx="316" ry="92" transform="rotate(-24 452 187)"/>
				<path d="M447 0V450M185 188H785M81 402L770 0M486 450L681 0" opacity=".55"/>
				<path d="M231 56h16m-8-8v16M739 93h16m-8-8v16M99 247h16m-8-8v16" stroke-width="2"/>
			</g>
			<g fill="currentColor">
				<circle cx="246" cy="195" r="7"/>
				<circle cx="658" cy="46" r="5"/>
				<path d="M38 350L702 23 714 43 115 360Z"/>
				<path d="M104 373L724 54 726 58 104 378Z"/>
				{#each Array(18) as _,i}
					<rect x={310+i*7} y="16" width="1" height={i%4===0?12:5}/>
				{/each}
			</g>
			<path fill="var(--heat)" d="M481 269L800 96V130L452 295Z"/>
			<clipPath id="slope"><path d="M0 450L300 200H800V450Z"/></clipPath>
			<image clip-path="url(#slope)" href={ridge} width="800" height="276" y="175" preserveAspectRatio="none"/>
			<path fill="var(--cold)" d="M126 450L763 173 781 209 312 450Z"/>
			<path fill="var(--bg-surface)" d="M378 450L800 219V222L385 450Z"/>
			<path fill="var(--heat)" d="M23 418L336 279 340 288 38 433Z"/>
			<g stroke="#faf8f1" stroke-width="2">
				{#each Array(12) as _,i}
					<path d={`M${640+i*8} 417l9 -17`}/>
				{/each}
			</g>
		</svg>
	{/if}
	<button type="button" class="font-mono" aria-pressed={spatial} onclick={()=> spatial=!spatial}>
		<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
			<path d="M10 1 18 5.5v9L10 19l-8-4.5v-9zM2 5.5l8 4.6 8-4.6M10 10v9"/>
		</svg>
		{spatial ? '返回海报' : '3D 构成'}
	</button>
</div>

<style>
	.horizon,.poster {width:100%;height:100%;position:absolute;inset:0}
	button {position:absolute;right:16px;top:16px;display:flex;align-items:center;gap:7px;padding:8px 11px;font-size:12px;font-weight:700;border:1px solid;background:var(--bg-surface)}
	button:hover {color:var(--bg-surface);background:var(--ink-primary);border-color:var(--ink-primary)}
	@media(max-width:540px){button{font-size:10px;right:8px;top:8px;padding:5px 7px}}
</style>
