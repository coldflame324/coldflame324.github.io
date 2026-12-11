<script lang="ts">
import { onDestroy, onMount, tick } from "svelte";

interface Props {
	class?: string;
}
const { class: className = "" }: Props = $props();

type ConfigMode = 0 | 1 | 2;

let containerEl: HTMLDivElement | undefined;
let configIdx = $state<ConfigMode>(0);
let mountedDesktop = $state(false);
let webglFailed = $state(false);

let cleanupFn: (() => void) | null = null;
let setConfigExternal: ((idx: ConfigMode) => void) | null = null;

function cycleConfig() {
	const next = ((configIdx + 1) % 3) as ConfigMode;
	configIdx = next;
	setConfigExternal?.(next);
}

onMount(async () => {
	if (!window.matchMedia("(min-width: 1024px)").matches) {
		return;
	}
	mountedDesktop = true;
	await tick();

	if (!containerEl || typeof WebGL2RenderingContext === "undefined") {
		webglFailed = true;
		return;
	}

	try {
		const THREE = await import("three");
		if (!containerEl) return;

		const disposables: { dispose: () => void }[] = [];
		const track = <T extends { dispose: () => void }>(res: T): T => {
			disposables.push(res);
			return res;
		};

		const reducedMotion = window.matchMedia(
			"(prefers-reduced-motion: reduce)",
		).matches;

		const width = Math.max(containerEl.clientWidth, 1);
		const height = Math.max(containerEl.clientHeight, 1);
		const aspect = width / height;

		const renderer = new THREE.WebGLRenderer({
			antialias: true,
			alpha: true,
			powerPreference: "high-performance",
		});
		renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		renderer.setSize(width, height);
		renderer.shadowMap.enabled = false;
		renderer.toneMapping = THREE.NoToneMapping;
		renderer.outputColorSpace = THREE.SRGBColorSpace;
		renderer.domElement.style.display = "block";
		renderer.domElement.style.width = "100%";
		renderer.domElement.style.height = "100%";
		containerEl.appendChild(renderer.domElement);

		const scene = new THREE.Scene();

		const frustumHalfH = 2.4;
		const camera = new THREE.OrthographicCamera(
			-frustumHalfH * aspect,
			frustumHalfH * aspect,
			frustumHalfH,
			-frustumHalfH,
			0.1,
			40,
		);
		camera.position.set(4.2, 2.7, 7.2);
		camera.lookAt(0, 0, 0);

		const prounRoot = new THREE.Group();
		scene.add(prounRoot);

		// Flat unlit MeshBasicMaterials (strictly 4 print tones)
		const inkPrimaryMat = track(new THREE.MeshBasicMaterial({ color: 0x111214 }));
		const inkSecondaryMat = track(new THREE.MeshBasicMaterial({ color: 0x2f333b }));
		const heatMat = track(new THREE.MeshBasicMaterial({ color: 0xe63218 }));
		const coldMat = track(new THREE.MeshBasicMaterial({ color: 0x1342d8 }));
		const edgeLineMat = track(
			new THREE.LineBasicMaterial({
				color: 0x111214,
				transparent: true,
				opacity: 0.25,
			}),
		);
		const axisLineMat = track(
			new THREE.LineBasicMaterial({
				color: 0x111214,
				transparent: true,
				opacity: 0.22,
			}),
		);

		// Layer 1 (z = -1.25): Large Open Geometric Ring + Full-Span Construction Hairlines
		const layerRing = new THREE.Group();
		layerRing.position.set(0.95, 0.05, -1.25);
		prounRoot.add(layerRing);

		const ringShape = new THREE.Shape();
		ringShape.absarc(0, 0, 1.45, 0, Math.PI * 2, false);
		const ringHole = new THREE.Path();
		ringHole.absarc(0, 0, 1.24, 0, Math.PI * 2, true);
		ringShape.holes.push(ringHole);

		const ringGeo = track(
			new THREE.ExtrudeGeometry(ringShape, {
				depth: 0.08,
				bevelEnabled: false,
				curveSegments: 72,
			}),
		);
		ringGeo.center();
		const ringMesh = new THREE.Mesh(ringGeo, heatMat);
		layerRing.add(ringMesh);

		// Wide architectural drafting hairlines across the canvas
		const axisPts = [
			new THREE.Vector3(-4.6, 0, 0),
			new THREE.Vector3(4.6, 0, 0),
			new THREE.Vector3(0, -2.2, 0),
			new THREE.Vector3(0, 2.2, 0),
			new THREE.Vector3(-3.8, -1.65, 0),
			new THREE.Vector3(3.8, 1.65, 0),
		];
		const axisGeo = track(new THREE.BufferGeometry().setFromPoints(axisPts));
		const axisLines = new THREE.LineSegments(axisGeo, axisLineMat);
		prounRoot.add(axisLines);
		axisLines.position.z = -1.45;

		// Layer 2 (z = -0.50): Separated Vertical Tower + Long Horizontal Cantilever Bar
		const layerSlabs = new THREE.Group();
		layerSlabs.position.set(0, 0, -0.5);
		prounRoot.add(layerSlabs);

		const towerGeo = track(new THREE.BoxGeometry(0.52, 2.85, 0.24));
		const towerMesh = new THREE.Mesh(towerGeo, inkPrimaryMat);
		towerMesh.position.set(-2.25, 0.05, 0);
		layerSlabs.add(towerMesh);

		const barGeo = track(new THREE.BoxGeometry(2.65, 0.24, 0.24));
		const barMesh = new THREE.Mesh(barGeo, inkSecondaryMat);
		barMesh.position.set(0.15, -1.18, 0);
		layerSlabs.add(barMesh);
		const barEdge = new THREE.LineSegments(
			track(new THREE.EdgesGeometry(barGeo)),
			edgeLineMat,
		);
		barEdge.position.copy(barMesh.position);
		layerSlabs.add(barEdge);

		// Layer 3 (z = +0.30): Long Sweeping Vermilion Diagonal Beam (spans ~75% width)
		const layerWedge = new THREE.Group();
		layerWedge.position.set(0.1, 0.2, 0.3);
		prounRoot.add(layerWedge);

		const wedgeShape = new THREE.Shape();
		wedgeShape.moveTo(-2.5, -0.07);
		wedgeShape.lineTo(2.5, 0.05);
		wedgeShape.lineTo(2.26, 0.42);
		wedgeShape.lineTo(-2.5, 0.07);
		wedgeShape.closePath();

		const wedgeGeo = track(
			new THREE.ExtrudeGeometry(wedgeShape, {
				depth: 0.14,
				bevelEnabled: false,
			}),
		);
		wedgeGeo.center();
		const wedgeMesh = new THREE.Mesh(wedgeGeo, heatMat);
		wedgeMesh.rotation.z = 0.42;
		layerWedge.add(wedgeMesh);

		// Layer 4 (z = +1.05): Klein Cobalt Counterweight Block + Crisp Wireframe Frame
		const layerCold = new THREE.Group();
		layerCold.position.set(2.35, 0.78, 1.05);
		prounRoot.add(layerCold);

		const coldBoxGeo = track(new THREE.BoxGeometry(0.72, 0.72, 0.38));
		const coldBox = new THREE.Mesh(coldBoxGeo, coldMat);
		layerCold.add(coldBox);

		const coldOutlineGeo = track(new THREE.BoxGeometry(0.98, 0.98, 0.04));
		const coldOutline = new THREE.LineSegments(
			track(new THREE.EdgesGeometry(coldOutlineGeo)),
			edgeLineMat,
		);
		coldOutline.position.set(0, 0, -0.25);
		layerCold.add(coldOutline);

		const applyThemeToScene = (dark: boolean) => {
			inkPrimaryMat.color.setHex(dark ? 0xedeae2 : 0x111214);
			inkSecondaryMat.color.setHex(dark ? 0x5e6573 : 0x2f333b);
			heatMat.color.setHex(dark ? 0xff4524 : 0xe63218);
			coldMat.color.setHex(dark ? 0x4b82ff : 0x1342d8);
			edgeLineMat.color.setHex(dark ? 0xedeae2 : 0x111214);
			edgeLineMat.opacity = dark ? 0.65 : 0.22;
			axisLineMat.color.setHex(dark ? 0xf2efe9 : 0x111214);
			axisLineMat.opacity = dark ? 0.22 : 0.18;
		};

		applyThemeToScene(document.documentElement.classList.contains("dark"));

		const themeObserver = new MutationObserver(() => {
			applyThemeToScene(document.documentElement.classList.contains("dark"));
		});
		themeObserver.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ["class"],
		});

		// 3 strongly differentiated asymmetric Lissitzky compositions (zero Z-interpenetration)
		const CONFIGS: Record<
			ConfigMode,
			{
				rootRotY: number;
				towerPos: [number, number];
				barPos: [number, number];
				barScaleX: number;
				wedgePos: [number, number];
				wedgeRotZ: number;
				wedgeScaleX: number;
				ringPos: [number, number];
				ringScale: number;
				coldPos: [number, number];
			}
		> = {
			// 1/3: Diagonal Flight — full-width red beam soaring from far-left ink tower to upper-right cobalt anchor
			0: {
				rootRotY: 0,
				towerPos: [-2.25, 0.05],
				barPos: [0.15, -1.18],
				barScaleX: 1.0,
				wedgePos: [0.1, 0.2],
				wedgeRotZ: 0.42,
				wedgeScaleX: 1.0,
				ringPos: [0.95, 0.05],
				ringScale: 0.92,
				coldPos: [2.35, 0.78],
			},
			// 2/3: Cantilevered Tower — right-anchored tower + bold upper-left cantilever + steep plunging red spear
			1: {
				rootRotY: 0.18,
				towerPos: [2.15, 0.1],
				barPos: [-0.65, 1.08],
				barScaleX: 1.15,
				wedgePos: [-1.15, -0.05],
				wedgeRotZ: -0.84,
				wedgeScaleX: 0.78,
				ringPos: [1.45, 0.15],
				ringScale: 0.78,
				coldPos: [-2.35, -0.95],
			},
			// 3/3: Orbital Stepped Planes — large left orbital ring + stepped right monolith + low horizon thrust
			2: {
				rootRotY: -0.16,
				towerPos: [2.25, -0.05],
				barPos: [0.1, -1.22],
				barScaleX: 0.9,
				wedgePos: [-0.25, -0.65],
				wedgeRotZ: 0.14,
				wedgeScaleX: 0.92,
				ringPos: [-1.45, 0.15],
				ringScale: 1.22,
				coldPos: [2.15, 1.05],
			},
		};

		let activeConfig: ConfigMode = 0;
		let curRootRotY = 0;
		const curTowerPos = new THREE.Vector2(-2.25, 0.05);
		const curBarPos = new THREE.Vector2(0.15, -1.18);
		let curBarScaleX = 1.0;
		const curWedgePos = new THREE.Vector2(0.1, 0.2);
		let curWedgeRotZ = 0.42;
		let curWedgeScaleX = 1.0;
		const curRingPos = new THREE.Vector2(0.95, 0.05);
		let curRingScale = 0.92;
		const curColdPos = new THREE.Vector2(2.35, 0.78);

		setConfigExternal = (idx: ConfigMode) => {
			activeConfig = idx;
		};

		let pointerX = 0;
		let pointerY = 0;
		let smoothPX = 0;
		let smoothPY = 0;

		const onPointerMove = (e: PointerEvent) => {
			if (!containerEl) return;
			const rect = containerEl.getBoundingClientRect();
			pointerX = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
			pointerY = ((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 - 1;
		};

		containerEl.addEventListener("pointermove", onPointerMove);

		const resizeObserver = new ResizeObserver(() => {
			if (!containerEl) return;
			const w = Math.max(containerEl.clientWidth, 1);
			const h = Math.max(containerEl.clientHeight, 1);
			const a = w / h;
			camera.left = -frustumHalfH * a;
			camera.right = frustumHalfH * a;
			camera.top = frustumHalfH;
			camera.bottom = -frustumHalfH;
			camera.updateProjectionMatrix();
			renderer.setSize(w, h);
		});
		resizeObserver.observe(containerEl);

		let rafId = 0;
		let elapsed = 0;
		let lastTs = performance.now();

		const renderLoop = (now: number) => {
			rafId = requestAnimationFrame(renderLoop);
			const dt = Math.min(0.05, (now - lastTs) / 1000);
			lastTs = now;
			if (!reducedMotion) elapsed += dt;

			const tgt = CONFIGS[activeConfig];
			const damp = 1 - Math.exp(-6 * dt);

			curRootRotY += (tgt.rootRotY - curRootRotY) * damp;
			curTowerPos.lerp(new THREE.Vector2(...tgt.towerPos), damp);
			curBarPos.lerp(new THREE.Vector2(...tgt.barPos), damp);
			curBarScaleX += (tgt.barScaleX - curBarScaleX) * damp;
			curWedgePos.lerp(new THREE.Vector2(...tgt.wedgePos), damp);
			curWedgeRotZ += (tgt.wedgeRotZ - curWedgeRotZ) * damp;
			curWedgeScaleX += (tgt.wedgeScaleX - curWedgeScaleX) * damp;
			curRingPos.lerp(new THREE.Vector2(...tgt.ringPos), damp);
			curRingScale += (tgt.ringScale - curRingScale) * damp;
			curColdPos.lerp(new THREE.Vector2(...tgt.coldPos), damp);

			smoothPX += (pointerX - smoothPX) * damp;
			smoothPY += (pointerY - smoothPY) * damp;

			const breathe = reducedMotion ? 0 : Math.sin(elapsed * 0.42) * 0.055;
			prounRoot.rotation.y = curRootRotY + breathe + smoothPX * 0.1;
			prounRoot.rotation.x = smoothPY * 0.05;

			towerMesh.position.set(curTowerPos.x, curTowerPos.y, 0);
			barMesh.position.set(curBarPos.x, curBarPos.y, 0);
			barMesh.scale.set(curBarScaleX, 1, 1);
			barEdge.position.copy(barMesh.position);
			barEdge.scale.copy(barMesh.scale);

			layerWedge.position.set(curWedgePos.x, curWedgePos.y, 0.3);
			wedgeMesh.rotation.z = curWedgeRotZ;
			wedgeMesh.scale.set(curWedgeScaleX, 1, 1);

			layerRing.position.set(curRingPos.x, curRingPos.y, -1.25);
			layerRing.scale.setScalar(curRingScale);

			layerCold.position.set(curColdPos.x, curColdPos.y, 1.05);
			if (!reducedMotion) {
				coldBox.rotation.z = Math.sin(elapsed * 0.35) * 0.06;
			}

			renderer.render(scene, camera);
		};
		rafId = requestAnimationFrame(renderLoop);

		cleanupFn = () => {
			cancelAnimationFrame(rafId);
			themeObserver.disconnect();
			resizeObserver.disconnect();
			containerEl?.removeEventListener("pointermove", onPointerMove);
			for (const d of disposables) d.dispose();
			renderer.dispose();
			if (renderer.domElement.parentNode) {
				renderer.domElement.parentNode.removeChild(renderer.domElement);
			}
		};
	} catch {
		webglFailed = true;
	}
});

onDestroy(() => {
	cleanupFn?.();
	cleanupFn = null;
	setConfigExternal = null;
});
</script>

<div class="relative w-full h-full min-h-[420px] arch-grid-bg overflow-hidden select-none {className}">
	{#if mountedDesktop && !webglFailed}
		<div
			bind:this={containerEl}
			onclick={cycleConfig}
			role="button"
			tabindex="0"
			aria-label="构成主义几何构图，点击切换构型"
			onkeydown={(e) => {
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					cycleConfig();
				}
			}}
			class="w-full h-full cursor-pointer"
		></div>

		<button
			type="button"
			onclick={cycleConfig}
			class="absolute right-3 bottom-3 z-10 px-2.5 py-1.5 border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs text-[var(--ink-primary)] hover:bg-[var(--ink-primary)] hover:text-[var(--bg-page)] transition-colors cursor-pointer"
			title="切换构成形态"
		>
			构型 {configIdx + 1}/3 ↻
		</button>
	{:else}
		<div
			class="w-full h-full flex items-center justify-center p-8 cursor-pointer"
			onclick={cycleConfig}
			role="button"
			tabindex="0"
			onkeydown={(e) => {
				if (e.key === "Enter" || e.key === " ") cycleConfig();
			}}
		>
			<svg viewBox="0 0 420 300" class="w-full max-w-[380px] h-auto" aria-label="构成主义几何构图">
				<circle cx="245" cy="150" r="90" fill="none" stroke="var(--heat)" stroke-width="14" />
				<rect x="64" y="24" width="44" height="240" fill="var(--ink-primary)" />
				<polygon points="36,220 365,58 380,92 58,244" fill="var(--heat)" />
				<rect x="310" y="164" width="68" height="68" fill="var(--cold)" />
			</svg>
		</div>
	{/if}
</div>
