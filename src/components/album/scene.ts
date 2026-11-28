import type { OrbitControls as OrbitControlsType } from "three/examples/jsm/controls/OrbitControls.js";
import type * as THREE_NS from "three";
import { formatDuration } from "@/scripts/album-player";

export const PALETTE = {
	INK: "#1E2B26",
	BODY_FOG: "#EDF1EA",
	BODY_SHADOW: "#C9D6CE",
	TRAY_DARK: "#24332D",
	WOOD_BASE: "#C08552",
	WOOD_DARK: "#9A5E36",
	WOOD_HIGHLIGHT: "#D9A274",
	EMERALD: "#5FA383",
	EMERALD_LIGHT: "#A8D5BF",
	CREAM_BTN: "#F3EBDD",
	LCD_BG: "#13201B",
	LCD_TEXT: "#9FF2C8",
} as const;

export type HitTarget =
	| "btn-eject"
	| "btn-prev"
	| "btn-play"
	| "btn-next"
	| "btn-loop"
	| "knob"
	| "lid"
	| "disc";

export interface SceneState {
	playing: boolean;
	trackNo: number;
	trackTitle: string;
	vocal: string;
	albumTitle: string;
	time: number;
	volume: number;
	loop: "all" | "one";
	analyser: AnalyserNode | null;
}

export interface SceneCallbacks {
	onHit: (target: HitTarget) => void;
	onVolumeDrag: (delta: number) => void;
	getState: () => SceneState;
}

export interface AlbumSceneHandle {
	setLidOpen: (open: boolean) => void;
	isLidOpen: () => boolean;
	triggerButtonPress: (
		name: "btn-eject" | "btn-prev" | "btn-play" | "btn-next" | "btn-loop",
	) => void;
	showVolumeHud: (vol: number) => void;
	resize: () => void;
	setPaused: (paused: boolean) => void;
	dispose: () => void;
}

interface ButtonAnim {
	mesh: THREE_NS.Group;
	baseY: number;
	press: number;
	hover: boolean;
}

interface FloatingNote {
	sprite: THREE_NS.Sprite;
	vx: number;
	vy: number;
	age: number;
	life: number;
	phase: number;
	baseScale: number;
}

interface MistParticle {
	sprite: THREE_NS.Sprite;
	baseX: number;
	baseY: number;
	baseZ: number;
	speed: number;
	phase: number;
}

export async function createAlbumScene(
	container: HTMLElement,
	discUrl: string,
	callbacks: SceneCallbacks,
): Promise<AlbumSceneHandle> {
	const [THREE, { OrbitControls }, { RoundedBoxGeometry }] = await Promise.all(
		[
			import("three"),
			import("three/examples/jsm/controls/OrbitControls.js"),
			import("three/examples/jsm/geometries/RoundedBoxGeometry.js"),
		],
	);

	const disposables: { dispose: () => void }[] = [];
	const track = <T extends { dispose: () => void }>(item: T): T => {
		disposables.push(item);
		return item;
	};

	const reducedMotion = window.matchMedia(
		"(prefers-reduced-motion: reduce)",
	).matches;

	const width = Math.max(container.clientWidth, 1);
	const height = Math.max(container.clientHeight, 1);

	const renderer = new THREE.WebGLRenderer({
		antialias: true,
		alpha: true,
		powerPreference: "high-performance",
	});
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
	renderer.setSize(width, height);
	renderer.toneMapping = THREE.NoToneMapping;
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	renderer.domElement.style.display = "block";
	renderer.domElement.style.width = "100%";
	renderer.domElement.style.height = "100%";
	renderer.domElement.style.touchAction = "pan-y";
	container.appendChild(renderer.domElement);

	const scene = new THREE.Scene();

	const camera = new THREE.PerspectiveCamera(30, width / height, 0.1, 50);
	const defaultCamPos = new THREE.Vector3(4.6, 4.2, 6.4);
	const camTarget = new THREE.Vector3(0, 0.2, 0);
	camera.position.copy(defaultCamPos);
	camera.lookAt(camTarget);

	const controls: OrbitControlsType = new OrbitControls(
		camera,
		renderer.domElement,
	);
	controls.target.copy(camTarget);
	controls.enableZoom = false;
	controls.enablePan = false;
	controls.enableDamping = true;
	controls.dampingFactor = 0.08;
	controls.minPolarAngle = 0.6;
	controls.maxPolarAngle = 1.25;
	controls.minAzimuthAngle = -0.6;
	controls.maxAzimuthAngle = 0.65;
	controls.update();

	let lastControlInteraction = performance.now();
	let isUserOrbiting = false;
	controls.addEventListener("start", () => {
		isUserOrbiting = true;
		lastControlInteraction = performance.now();
	});
	controls.addEventListener("end", () => {
		isUserOrbiting = false;
		lastControlInteraction = performance.now();
	});

	// Lights: warm top-left key + cool-green bounce for Japanese anime shadows
	const keyLight = new THREE.DirectionalLight(0xfff6e8, 2.2);
	keyLight.position.set(-5.5, 7.5, 5.5);
	scene.add(keyLight);

	const hemiLight = new THREE.HemisphereLight(0xe6f2ec, 0x5e7f70, 0.9);
	scene.add(hemiLight);

	// 3-step cel-shading gradient map
	const gradData = new Uint8Array([
		110, 110, 110, 255, 190, 190, 190, 255, 255, 255, 255, 255,
	]);
	const gradientMap = track(
		new THREE.DataTexture(gradData, 3, 1, THREE.RGBAFormat),
	);
	gradientMap.minFilter = THREE.NearestFilter;
	gradientMap.magFilter = THREE.NearestFilter;
	gradientMap.generateMipmaps = false;
	gradientMap.needsUpdate = true;

	const makeToonMat = (
		color: string,
		map?: THREE_NS.Texture,
	): THREE_NS.MeshToonMaterial => {
		return track(
			new THREE.MeshToonMaterial({
				color: map ? 0xffffff : color,
				map: map ?? null,
				gradientMap,
			}),
		);
	};

	const outlineMat = track(
		new THREE.MeshBasicMaterial({
			color: PALETTE.INK,
			side: THREE.BackSide,
		}),
	);
	outlineMat.onBeforeCompile = (shader) => {
		shader.vertexShader = shader.vertexShader.replace(
			"#include <begin_vertex>",
			"#include <begin_vertex>\n\ttransformed += normal * 0.022;",
		);
	};

	const addOutline = (mesh: THREE_NS.Mesh): THREE_NS.Mesh => {
		const outline = new THREE.Mesh(mesh.geometry, outlineMat);
		outline.raycast = () => {};
		mesh.add(outline);
		return outline;
	};

	const interactiveMeshes: THREE_NS.Object3D[] = [];
	const registerHit = (obj: THREE_NS.Object3D, name: HitTarget): void => {
		obj.name = name;
		interactiveMeshes.push(obj);
	};

	// Root group for floating motion
	const playerGroup = new THREE.Group();
	scene.add(playerGroup);

	const bodyOffsetX = -0.4;
	const woodOffsetX = 1.85;
	const discX = -0.45;
	const discZ = -0.04;

	// 1. Main body (4.2 x 0.9 x 3.2, radius 0.28)
	const bodyGeo = track(new RoundedBoxGeometry(4.2, 0.9, 3.2, 5, 0.28));
	const bodyMat = makeToonMat(PALETTE.BODY_FOG);
	const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
	bodyMesh.position.set(bodyOffsetX, 0, 0);
	addOutline(bodyMesh);
	playerGroup.add(bodyMesh);

	// 4 small dark feet
	const footGeo = track(new THREE.CylinderGeometry(0.18, 0.2, 0.1, 16));
	const footMat = makeToonMat(PALETTE.TRAY_DARK);
	const footCoords: [number, number][] = [
		[-1.95, -1.15],
		[1.85, -1.15],
		[-1.95, 1.15],
		[1.85, 1.15],
	];
	for (const [fx, fz] of footCoords) {
		const foot = new THREE.Mesh(footGeo, footMat);
		foot.position.set(fx, -0.48, fz);
		addOutline(foot);
		playerGroup.add(foot);
	}

	// 2. Top disc well (recessed dark tray)
	const wellGeo = track(new THREE.CylinderGeometry(1.36, 1.38, 0.03, 48));
	const wellMat = makeToonMat(PALETTE.TRAY_DARK);
	const wellMesh = new THREE.Mesh(wellGeo, wellMat);
	wellMesh.position.set(discX, 0.445, discZ);
	playerGroup.add(wellMesh);

	const wellRimGeo = track(new THREE.TorusGeometry(1.36, 0.03, 10, 56));
	const wellRimMat = track(new THREE.MeshBasicMaterial({ color: PALETTE.INK }));
	const wellRim = new THREE.Mesh(wellRimGeo, wellRimMat);
	wellRim.rotation.x = Math.PI / 2;
	wellRim.position.set(discX, 0.46, discZ);
	playerGroup.add(wellRim);

	// 3. Disc group
	const discGroup = new THREE.Group();
	discGroup.position.set(discX, 0.482, discZ);
	playerGroup.add(discGroup);

	const discBaseGeo = track(new THREE.CylinderGeometry(1.2, 1.2, 0.025, 48));
	const discBaseMat = makeToonMat(PALETTE.BODY_FOG);
	const discBase = new THREE.Mesh(discBaseGeo, discBaseMat);
	addOutline(discBase);
	registerHit(discBase, "disc");
	discGroup.add(discBase);

	// Disc artwork top face
	const texLoader = new THREE.TextureLoader();
	const discArtTex = track(texLoader.load(discUrl));
	discArtTex.colorSpace = THREE.SRGBColorSpace;
	discArtTex.anisotropy = 4;

	const discTopGeo = track(new THREE.CircleGeometry(1.19, 48));
	const discTopMat = makeToonMat("#FFFFFF", discArtTex);
	const discTop = new THREE.Mesh(discTopGeo, discTopMat);
	discTop.rotation.x = -Math.PI / 2;
	discTop.position.y = 0.014;
	registerHit(discTop, "disc");
	discGroup.add(discTop);

	// Iridescent hard-edge anime highlight ring (r 1.0 - 1.2)
	const holoCanvas = document.createElement("canvas");
	holoCanvas.width = 512;
	holoCanvas.height = 512;
	const hctx = holoCanvas.getContext("2d");
	if (hctx) {
		hctx.clearRect(0, 0, 512, 512);
		const cx = 256;
		const cy = 256;
		const sectors: { start: number; end: number; color: string }[] = [
			{ start: 0.15, end: 0.65, color: "#7FFFD4" },
			{ start: 0.72, end: 0.92, color: "#FFFFFF" },
			{ start: 1.02, end: 1.38, color: "#FF9AE2" },
			{ start: 3.25, end: 3.72, color: "#78F5FF" },
			{ start: 3.8, end: 4.02, color: "#FFFFFF" },
			{ start: 4.12, end: 4.48, color: "#FFB3EC" },
		];
		for (const sec of sectors) {
			hctx.beginPath();
			hctx.moveTo(cx, cy);
			hctx.arc(cx, cy, 254, sec.start, sec.end);
			hctx.closePath();
			hctx.fillStyle = sec.color;
			hctx.fill();
		}
	}
	const holoTex = track(new THREE.CanvasTexture(holoCanvas));
	holoTex.colorSpace = THREE.SRGBColorSpace;
	const holoGeo = track(new THREE.RingGeometry(0.96, 1.19, 48));
	const holoMat = track(
		new THREE.MeshBasicMaterial({
			map: holoTex,
			transparent: true,
			opacity: 0.35,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
		}),
	);
	const holoRing = new THREE.Mesh(holoGeo, holoMat);
	holoRing.rotation.x = -Math.PI / 2;
	holoRing.position.y = 0.017;
	holoRing.raycast = () => {};
	discGroup.add(holoRing);

	// Emerald center hub
	const hubGeo = track(new THREE.CylinderGeometry(0.18, 0.2, 0.08, 24));
	const hubMat = makeToonMat(PALETTE.EMERALD);
	const hubMesh = new THREE.Mesh(hubGeo, hubMat);
	hubMesh.position.y = 0.03;
	addOutline(hubMesh);
	registerHit(hubMesh, "disc");
	discGroup.add(hubMesh);

	const spindleGeo = track(new THREE.CylinderGeometry(0.06, 0.06, 0.095, 16));
	const spindleMat = makeToonMat(PALETTE.TRAY_DARK);
	const spindleMesh = new THREE.Mesh(spindleGeo, spindleMat);
	spindleMesh.position.y = 0.035;
	discGroup.add(spindleMesh);

	// 4. Right walnut wood bar (0.9 x 1.05 x 3.2) with flat anime wood grain
	const woodCanvas = document.createElement("canvas");
	woodCanvas.width = 512;
	woodCanvas.height = 512;
	const wctx = woodCanvas.getContext("2d");
	if (wctx) {
		wctx.fillStyle = PALETTE.WOOD_BASE;
		wctx.fillRect(0, 0, 512, 512);

		const stripes = [
			{ x: 36, w: 26, amp: 14, freq: 0.018, color: PALETTE.WOOD_DARK },
			{ x: 112, w: 18, amp: 10, freq: 0.024, color: PALETTE.WOOD_HIGHLIGHT },
			{ x: 196, w: 32, amp: 16, freq: 0.015, color: PALETTE.WOOD_DARK },
			{ x: 288, w: 20, amp: 12, freq: 0.022, color: PALETTE.WOOD_HIGHLIGHT },
			{ x: 374, w: 28, amp: 14, freq: 0.017, color: PALETTE.WOOD_DARK },
			{ x: 454, w: 16, amp: 9, freq: 0.025, color: PALETTE.WOOD_HIGHLIGHT },
		];
		for (const s of stripes) {
			wctx.beginPath();
			for (let y = 0; y <= 512; y += 8) {
				const px = s.x + Math.sin(y * s.freq + s.x) * s.amp;
				if (y === 0) wctx.moveTo(px, y);
				else wctx.lineTo(px, y);
			}
			for (let y = 512; y >= 0; y -= 8) {
				const px = s.x + s.w + Math.sin(y * s.freq + s.x) * s.amp;
				wctx.lineTo(px, y);
			}
			wctx.closePath();
			wctx.fillStyle = s.color;
			wctx.fill();
		}

		// Two flat knots
		const drawKnot = (kx: number, ky: number, rx: number, ry: number) => {
			wctx.fillStyle = PALETTE.WOOD_DARK;
			wctx.beginPath();
			wctx.ellipse(kx, ky, rx, ry, 0.1, 0, Math.PI * 2);
			wctx.fill();

			wctx.fillStyle = PALETTE.WOOD_BASE;
			wctx.beginPath();
			wctx.ellipse(kx, ky, rx * 0.52, ry * 0.52, 0.1, 0, Math.PI * 2);
			wctx.fill();
		};
		drawKnot(150, 170, 20, 44);
		drawKnot(360, 360, 18, 38);
	}
	const woodTex = track(new THREE.CanvasTexture(woodCanvas));
	woodTex.colorSpace = THREE.SRGBColorSpace;
	woodTex.anisotropy = 4;

	const woodGeo = track(new RoundedBoxGeometry(0.9, 1.05, 3.2, 4, 0.2));
	const woodMat = makeToonMat(PALETTE.WOOD_BASE, woodTex);
	const woodMesh = new THREE.Mesh(woodGeo, woodMat);
	woodMesh.position.set(woodOffsetX, 0.06, 0);
	addOutline(woodMesh);
	playerGroup.add(woodMesh);

	// 5. Five top buttons on the wood bar (back to front)
	const drawButtonIcon = (
		type: "eject" | "prev" | "play" | "next" | "loop",
		bg: string,
	): THREE_NS.CanvasTexture => {
		const c = document.createElement("canvas");
		c.width = 128;
		c.height = 128;
		const ctx = c.getContext("2d");
		if (ctx) {
			ctx.fillStyle = bg;
			ctx.fillRect(0, 0, 128, 128);
			ctx.fillStyle = PALETTE.INK;
			ctx.strokeStyle = PALETTE.INK;
			ctx.lineWidth = 6;
			ctx.lineJoin = "round";
			ctx.lineCap = "round";

			if (type === "eject") {
				ctx.beginPath();
				ctx.moveTo(64, 34);
				ctx.lineTo(36, 70);
				ctx.lineTo(92, 70);
				ctx.closePath();
				ctx.fill();
				ctx.fillRect(36, 82, 56, 12);
			} else if (type === "prev") {
				ctx.fillRect(34, 40, 10, 48);
				ctx.beginPath();
				ctx.moveTo(48, 64);
				ctx.lineTo(88, 40);
				ctx.lineTo(88, 88);
				ctx.closePath();
				ctx.fill();
			} else if (type === "play") {
				ctx.beginPath();
				ctx.moveTo(46, 36);
				ctx.lineTo(92, 64);
				ctx.lineTo(46, 92);
				ctx.closePath();
				ctx.fill();
			} else if (type === "next") {
				ctx.fillRect(84, 40, 10, 48);
				ctx.beginPath();
				ctx.moveTo(80, 64);
				ctx.lineTo(40, 40);
				ctx.lineTo(40, 88);
				ctx.closePath();
				ctx.fill();
			} else {
				ctx.font = "bold 40px sans-serif";
				ctx.textAlign = "center";
				ctx.textBaseline = "middle";
				ctx.fillText("RPT", 64, 65);
			}
		}
		const t = track(new THREE.CanvasTexture(c));
		t.colorSpace = THREE.SRGBColorSpace;
		return t;
	};

	const buttonSpecs: {
		name: "btn-eject" | "btn-prev" | "btn-play" | "btn-next" | "btn-loop";
		z: number;
		r: number;
		color: string;
		icon: "eject" | "prev" | "play" | "next" | "loop";
	}[] = [
		{ name: "btn-eject", z: -1.1, r: 0.17, color: PALETTE.CREAM_BTN, icon: "eject" },
		{ name: "btn-prev", z: -0.58, r: 0.17, color: PALETTE.CREAM_BTN, icon: "prev" },
		{ name: "btn-play", z: 0.0, r: 0.24, color: PALETTE.EMERALD, icon: "play" },
		{ name: "btn-next", z: 0.58, r: 0.17, color: PALETTE.CREAM_BTN, icon: "next" },
		{ name: "btn-loop", z: 1.1, r: 0.17, color: PALETTE.CREAM_BTN, icon: "loop" },
	];

	const buttonAnims = new Map<string, ButtonAnim>();
	const baseBtnY = 0.6;

	for (const spec of buttonSpecs) {
		const btnGroup = new THREE.Group();
		btnGroup.position.set(woodOffsetX, baseBtnY, spec.z);

		const capGeo = track(
			new THREE.CylinderGeometry(spec.r, spec.r * 1.04, 0.12, 24),
		);
		const capMat = makeToonMat(spec.color);
		const capMesh = new THREE.Mesh(capGeo, capMat);
		addOutline(capMesh);
		registerHit(capMesh, spec.name);
		btnGroup.add(capMesh);

		const decalGeo = track(new THREE.CircleGeometry(spec.r * 0.85, 24));
		const decalTex = drawButtonIcon(spec.icon, spec.color);
		const decalMat = track(
			new THREE.MeshBasicMaterial({ map: decalTex }),
		);
		const decalMesh = new THREE.Mesh(decalGeo, decalMat);
		decalMesh.rotation.x = -Math.PI / 2;
		decalMesh.position.y = 0.062;
		registerHit(decalMesh, spec.name);
		btnGroup.add(decalMesh);

		playerGroup.add(btnGroup);
		buttonAnims.set(spec.name, {
			mesh: btnGroup,
			baseY: baseBtnY,
			press: 0,
			hover: false,
		});
	}

	// 6. Volume knob on front of wood bar
	const knobGroup = new THREE.Group();
	knobGroup.position.set(woodOffsetX, 0.02, 1.62);
	const knobGeo = track(new THREE.CylinderGeometry(0.24, 0.24, 0.18, 24));
	const knobMat = makeToonMat(PALETTE.CREAM_BTN);
	const knobMesh = new THREE.Mesh(knobGeo, knobMat);
	knobMesh.rotation.x = Math.PI / 2;
	addOutline(knobMesh);
	registerHit(knobMesh, "knob");
	knobGroup.add(knobMesh);

	// Indicator notch on knob face
	const notchGeo = track(new THREE.BoxGeometry(0.045, 0.12, 0.03));
	const notchMat = track(new THREE.MeshBasicMaterial({ color: PALETTE.INK }));
	const notchMesh = new THREE.Mesh(notchGeo, notchMat);
	notchMesh.position.set(0, 0.1, 0.092);
	registerHit(notchMesh, "knob");
	knobGroup.add(notchMesh);
	playerGroup.add(knobGroup);

	// 7. LCD screen on front left of main body
	const lcdCanvas = document.createElement("canvas");
	lcdCanvas.width = 512;
	lcdCanvas.height = 128;
	const lctx = lcdCanvas.getContext("2d");
	const lcdTex = track(new THREE.CanvasTexture(lcdCanvas));
	lcdTex.colorSpace = THREE.SRGBColorSpace;

	const lcdBezelGeo = track(new RoundedBoxGeometry(1.66, 0.48, 0.06, 3, 0.06));
	const lcdBezelMat = makeToonMat(PALETTE.TRAY_DARK);
	const lcdBezel = new THREE.Mesh(lcdBezelGeo, lcdBezelMat);
	lcdBezel.position.set(-0.92, 0.06, 1.595);
	addOutline(lcdBezel);
	playerGroup.add(lcdBezel);

	const lcdPlaneGeo = track(new THREE.PlaneGeometry(1.52, 0.36));
	const lcdPlaneMat = track(new THREE.MeshBasicMaterial({ map: lcdTex }));
	const lcdPlane = new THREE.Mesh(lcdPlaneGeo, lcdPlaneMat);
	lcdPlane.position.set(-0.92, 0.06, 1.628);
	playerGroup.add(lcdPlane);

	// 8. Front speaker grille (dot matrix decal)
	const grilleCanvas = document.createElement("canvas");
	grilleCanvas.width = 256;
	grilleCanvas.height = 128;
	const gctx = grilleCanvas.getContext("2d");
	if (gctx) {
		gctx.fillStyle = PALETTE.BODY_FOG;
		gctx.fillRect(0, 0, 256, 128);
		const cols = 10;
		const rows = 4;
		for (let r = 0; r < rows; r++) {
			for (let c = 0; c < cols; c++) {
				const gx = 20 + c * 24;
				const gy = 22 + r * 28;
				gctx.beginPath();
				gctx.arc(gx, gy, 6.5, 0, Math.PI * 2);
				gctx.fillStyle = PALETTE.BODY_SHADOW;
				gctx.fill();
				gctx.beginPath();
				gctx.arc(gx, gy - 1, 4.2, 0, Math.PI * 2);
				gctx.fillStyle = PALETTE.INK;
				gctx.fill();
			}
		}
	}
	const grilleTex = track(new THREE.CanvasTexture(grilleCanvas));
	grilleTex.colorSpace = THREE.SRGBColorSpace;
	const grilleGeo = track(new THREE.PlaneGeometry(1.06, 0.44));
	const grilleMat = track(new THREE.MeshBasicMaterial({ map: grilleTex }));
	const grilleMesh = new THREE.Mesh(grilleGeo, grilleMat);
	grilleMesh.position.set(0.66, 0.06, 1.602);
	playerGroup.add(grilleMesh);

	// 9. Glass flip lid (hinged at rear edge of disc well)
	const lidPivot = new THREE.Group();
	lidPivot.position.set(discX, 0.51, discZ - 1.44);
	playerGroup.add(lidPivot);

	const lidSize = 2.86;
	const lidThickness = 0.06;
	const lidGeo = track(new THREE.BoxGeometry(lidSize, lidThickness, lidSize));
	const lidMat = track(
		new THREE.MeshPhysicalMaterial({
			color: PALETTE.EMERALD_LIGHT,
			transparent: true,
			opacity: 0.28,
			roughness: 0.1,
			metalness: 0.05,
			depthWrite: false,
		}),
	);
	const lidMesh = new THREE.Mesh(lidGeo, lidMat);
	lidMesh.position.set(0, 0.03, lidSize / 2);
	registerHit(lidMesh, "lid");
	lidPivot.add(lidMesh);

	// Crisp INK edge outline on glass lid
	const lidEdgesGeo = track(new THREE.EdgesGeometry(lidGeo));
	const lidEdgesMat = track(
		new THREE.LineBasicMaterial({
			color: PALETTE.INK,
			transparent: true,
			opacity: 0.6,
		}),
	);
	const lidEdges = new THREE.LineSegments(lidEdgesGeo, lidEdgesMat);
	lidMesh.add(lidEdges);

	// Two diagonal white specular strips on glass lid (classic anime glass sheen)
	const stripMat = track(
		new THREE.MeshBasicMaterial({
			color: 0xffffff,
			transparent: true,
			opacity: 0.55,
			depthWrite: false,
			side: THREE.DoubleSide,
		}),
	);
	const strip1Geo = track(new THREE.PlaneGeometry(0.28, 2.35));
	const strip1 = new THREE.Mesh(strip1Geo, stripMat);
	strip1.rotation.x = -Math.PI / 2;
	strip1.rotation.z = 0.62;
	strip1.position.set(-0.28, 0.034, lidSize / 2 - 0.1);
	strip1.raycast = () => {};
	lidPivot.add(strip1);

	const strip2Geo = track(new THREE.PlaneGeometry(0.11, 2.15));
	const strip2 = new THREE.Mesh(strip2Geo, stripMat);
	strip2.rotation.x = -Math.PI / 2;
	strip2.rotation.z = 0.62;
	strip2.position.set(0.06, 0.034, lidSize / 2 + 0.04);
	strip2.raycast = () => {};
	lidPivot.add(strip2);

	// 10. Contact shadow plane underneath floating player
	const shadowCanvas = document.createElement("canvas");
	shadowCanvas.width = 256;
	shadowCanvas.height = 256;
	const sctx = shadowCanvas.getContext("2d");
	if (sctx) {
		const grad = sctx.createRadialGradient(128, 128, 18, 128, 128, 124);
		grad.addColorStop(0, "rgba(30, 43, 38, 0.34)");
		grad.addColorStop(0.6, "rgba(30, 43, 38, 0.15)");
		grad.addColorStop(1, "rgba(30, 43, 38, 0)");
		sctx.fillStyle = grad;
		sctx.fillRect(0, 0, 256, 256);
	}
	const shadowTex = track(new THREE.CanvasTexture(shadowCanvas));
	const shadowGeo = track(new THREE.PlaneGeometry(5.8, 4.4));
	const shadowMat = track(
		new THREE.MeshBasicMaterial({
			map: shadowTex,
			transparent: true,
			opacity: 0.78,
			depthWrite: false,
		}),
	);
	const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
	shadowPlane.rotation.x = -Math.PI / 2;
	shadowPlane.position.set(-0.08, -0.72, 0);
	shadowPlane.raycast = () => {};
	scene.add(shadowPlane);

	// 11. Mist sprites drifting around base
	const mistCanvas = document.createElement("canvas");
	mistCanvas.width = 128;
	mistCanvas.height = 128;
	const mctx = mistCanvas.getContext("2d");
	if (mctx) {
		const g = mctx.createRadialGradient(64, 64, 4, 64, 64, 60);
		g.addColorStop(0, "rgba(255, 255, 255, 0.95)");
		g.addColorStop(0.55, "rgba(237, 241, 234, 0.4)");
		g.addColorStop(1, "rgba(237, 241, 234, 0)");
		mctx.fillStyle = g;
		mctx.fillRect(0, 0, 128, 128);
	}
	const mistTex = track(new THREE.CanvasTexture(mistCanvas));
	const mistSprites: MistParticle[] = [];
	for (let i = 0; i < 14; i++) {
		const smat = track(
			new THREE.SpriteMaterial({
				map: mistTex,
				transparent: true,
				opacity: 0.25,
				depthWrite: false,
			}),
		);
		const sprite = new THREE.Sprite(smat);
		const angle = (i / 14) * Math.PI * 2;
		const radius = 1.9 + (i % 3) * 0.55;
		const bx = Math.cos(angle) * radius;
		const bz = Math.sin(angle) * radius * 0.78;
		const by = -0.58 + (i % 4) * 0.08;
		sprite.position.set(bx, by, bz);
		const scale = 1.3 + (i % 3) * 0.45;
		sprite.scale.set(scale * 1.4, scale * 0.7, 1);
		sprite.raycast = () => {};
		scene.add(sprite);
		mistSprites.push({
			sprite,
			baseX: bx,
			baseY: by,
			baseZ: bz,
			speed: 0.35 + (i % 5) * 0.08,
			phase: i * 1.1,
		});
	}

	// 12. Music note sprites (♪ / ♫ / ✦)
	const noteSymbols = ["♪", "♫", "✦"] as const;
	const noteTextures = noteSymbols.map((sym) => {
		const nc = document.createElement("canvas");
		nc.width = 128;
		nc.height = 128;
		const nctx = nc.getContext("2d");
		if (nctx) {
			nctx.font = "bold 76px sans-serif";
			nctx.textAlign = "center";
			nctx.textBaseline = "middle";
			nctx.lineJoin = "round";
			nctx.lineWidth = 12;
			nctx.strokeStyle = PALETTE.INK;
			nctx.strokeText(sym, 64, 68);
			nctx.fillStyle = PALETTE.EMERALD;
			nctx.fillText(sym, 64, 68);
			// Cream highlight dot
			nctx.fillStyle = PALETTE.CREAM_BTN;
			nctx.beginPath();
			nctx.arc(52, 48, 5, 0, Math.PI * 2);
			nctx.fill();
		}
		const t = track(new THREE.CanvasTexture(nc));
		t.colorSpace = THREE.SRGBColorSpace;
		return t;
	});

	const notes: FloatingNote[] = [];
	let noteSpawnAccum = 0;

	const spawnNote = () => {
		if (notes.length >= 8) return;
		const tex = noteTextures[Math.floor(Math.random() * noteTextures.length)];
		const mat = new THREE.SpriteMaterial({
			map: tex,
			transparent: true,
			opacity: 1,
			depthWrite: false,
		});
		const sprite = new THREE.Sprite(mat);
		sprite.position.set(
			discX + (Math.random() - 0.5) * 1.5,
			0.75,
			discZ + (Math.random() - 0.5) * 1.2,
		);
		const baseScale = 0.34 + Math.random() * 0.1;
		sprite.scale.set(baseScale, baseScale, 1);
		sprite.raycast = () => {};
		scene.add(sprite);
		notes.push({
			sprite,
			vx: (Math.random() - 0.5) * 0.22,
			vy: 0.72 + Math.random() * 0.25,
			age: 0,
			life: 2.0,
			phase: Math.random() * Math.PI * 2,
			baseScale,
		});
	};

	// Raycasting + volume knob drag
	const raycaster = new THREE.Raycaster();
	const pointerNdc = new THREE.Vector2();
	let draggingKnob = false;
	let dragStartY = 0;
	let downPos = { x: 0, y: 0 };

	const pickHit = (clientX: number, clientY: number): HitTarget | null => {
		const rect = renderer.domElement.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return null;
		pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
		pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
		raycaster.setFromCamera(pointerNdc, camera);
		const hits = raycaster.intersectObjects(interactiveMeshes, false);
		if (hits.length === 0) return null;
		return (hits[0].object.name as HitTarget) || null;
	};

	const onPointerMove = (e: PointerEvent) => {
		if (draggingKnob) {
			const dy = dragStartY - e.clientY;
			dragStartY = e.clientY;
			callbacks.onVolumeDrag(dy / 140);
			lastControlInteraction = performance.now();
			return;
		}
		const hit = pickHit(e.clientX, e.clientY);
		renderer.domElement.style.cursor = hit
			? hit === "knob"
				? "ns-resize"
				: "pointer"
			: "grab";
		for (const [k, b] of buttonAnims) {
			b.hover = hit === k;
		}
	};

	const onPointerDown = (e: PointerEvent) => {
		downPos = { x: e.clientX, y: e.clientY };
		const hit = pickHit(e.clientX, e.clientY);
		if (hit === "knob") {
			draggingKnob = true;
			dragStartY = e.clientY;
			controls.enabled = false;
			renderer.domElement.setPointerCapture(e.pointerId);
		}
	};

	const onPointerUp = (e: PointerEvent) => {
		if (draggingKnob) {
			draggingKnob = false;
			controls.enabled = true;
			try {
				renderer.domElement.releasePointerCapture(e.pointerId);
			} catch {
				// ignore
			}
			return;
		}
		const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
		if (dist > 6) return;
		const hit = pickHit(e.clientX, e.clientY);
		if (hit && hit !== "knob") {
			callbacks.onHit(hit);
			lastControlInteraction = performance.now();
		}
	};

	const onPointerLeave = () => {
		for (const b of buttonAnims.values()) {
			b.hover = false;
		}
	};

	renderer.domElement.addEventListener("pointermove", onPointerMove);
	renderer.domElement.addEventListener("pointerdown", onPointerDown);
	renderer.domElement.addEventListener("pointerup", onPointerUp);
	renderer.domElement.addEventListener("pointerleave", onPointerLeave);

	// Animation state
	let lidOpen = false;
	let lidAngle = 0;
	let lidVelocity = 0;
	let discSpeed = 0;
	let volHudUntil = 0;
	let volHudValue = 0.7;
	let paused = false;
	let disposed = false;
	let rafId = 0;
	let lastTime = performance.now();
	let elapsed = 0;
	let lcdDrawTimer = 0;
	let freqBins: Uint8Array<ArrayBuffer> | null = null;
	let smoothedPeaks = new Float32Array(28);

	const drawLcd = (now: number, rms: number) => {
		if (!lctx) return;
		const st = callbacks.getState();

		lctx.fillStyle = PALETTE.LCD_BG;
		lctx.fillRect(0, 0, 512, 128);

		// Subtle scanlines
		lctx.fillStyle = "rgba(159, 242, 200, 0.04)";
		for (let y = 0; y < 128; y += 4) {
			lctx.fillRect(0, y, 512, 1);
		}

		// Top row: TRK 01  02:14 or VOL 07
		lctx.fillStyle = PALETTE.LCD_TEXT;
		lctx.font = 'bold 26px "JetBrains Mono", ui-monospace, monospace';
		lctx.textBaseline = "top";
		if (now < volHudUntil) {
			const lvl = Math.round(volHudValue * 10)
				.toString()
				.padStart(2, "0");
			lctx.fillText(`VOL ${lvl}`, 18, 12);
			// Volume bar
			lctx.fillStyle = "rgba(159, 242, 200, 0.25)";
			lctx.fillRect(160, 20, 320, 12);
			lctx.fillStyle = PALETTE.LCD_TEXT;
			lctx.fillRect(160, 20, 320 * volHudValue, 12);
		} else {
			const trk = st.trackNo.toString().padStart(2, "0");
			const tm = formatDuration(st.time);
			const icon = st.playing ? "▶" : "❚❚";
			lctx.fillText(`${icon} TRK ${trk}  ${tm}`, 18, 12);

			// Loop badge on top right
			lctx.font = 'bold 20px "JetBrains Mono", ui-monospace, monospace';
			lctx.fillStyle =
				st.loop === "one" ? PALETTE.EMERALD_LIGHT : "rgba(159, 242, 200, 0.65)";
			lctx.fillText(st.loop === "one" ? "RPT1" : "ALL", 438, 15);
		}

		// Middle scrolling title: trackTitle · vocal
		const scrollLabel = `${st.trackTitle} · ${st.vocal}   ·   ${st.albumTitle}   `;
		lctx.font = "22px sans-serif";
		lctx.fillStyle = PALETTE.LCD_TEXT;
		const offset = st.playing ? (elapsed * 36) % 260 : 0;
		lctx.save();
		lctx.beginPath();
		lctx.rect(18, 44, 476, 32);
		lctx.clip();
		lctx.fillText(scrollLabel + scrollLabel, 18 - offset, 47);
		lctx.restore();

		// Bottom: Mountain silhouette spectrum driven by AnalyserNode
		const analyser = st.analyser;
		const count = smoothedPeaks.length;
		if (analyser && st.playing) {
			if (!freqBins || freqBins.length !== analyser.frequencyBinCount) {
				freqBins = new Uint8Array(
					new ArrayBuffer(analyser.frequencyBinCount),
				);
			}
			analyser.getByteFrequencyData(freqBins);
			for (let i = 0; i < count; i++) {
				const binIdx = Math.min(
					freqBins.length - 1,
					Math.floor((i / count) * (freqBins.length * 0.7)),
				);
				const val = freqBins[binIdx] / 255;
				smoothedPeaks[i] = smoothedPeaks[i] * 0.65 + val * 0.35;
			}
		} else {
			for (let i = 0; i < count; i++) {
				const baseRidge =
					Math.sin((i / count) * Math.PI) * 0.22 +
					Math.sin((i / count) * Math.PI * 3) * 0.08;
				smoothedPeaks[i] =
					smoothedPeaks[i] * 0.85 + Math.max(0.05, baseRidge) * 0.15;
			}
		}

		const baseLine = 122;
		const maxH = 38 + rms * 8;
		lctx.beginPath();
		lctx.moveTo(16, baseLine);
		for (let i = 0; i < count; i++) {
			const x = 16 + (i / (count - 1)) * 480;
			// Taper edges to shape a mountain range silhouette
			const envelope = 0.35 + 0.65 * Math.sin((i / (count - 1)) * Math.PI);
			const h = 4 + smoothedPeaks[i] * maxH * envelope;
			lctx.lineTo(x, baseLine - h);
		}
		lctx.lineTo(496, baseLine);
		lctx.closePath();
		lctx.fillStyle = "rgba(95, 163, 131, 0.55)";
		lctx.fill();
		lctx.strokeStyle = PALETTE.LCD_TEXT;
		lctx.lineWidth = 2;
		lctx.stroke();

		lcdTex.needsUpdate = true;
	};

	const computeRms = (analyser: AnalyserNode | null, playing: boolean): number => {
		if (!analyser || !playing) return 0;
		if (!freqBins || freqBins.length !== analyser.frequencyBinCount) {
			freqBins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
		}
		analyser.getByteFrequencyData(freqBins);
		let sum = 0;
		const len = Math.min(24, freqBins.length);
		for (let i = 0; i < len; i++) {
			const v = freqBins[i] / 255;
			sum += v * v;
		}
		return Math.sqrt(sum / Math.max(1, len));
	};

	const animate = (now: number) => {
		if (disposed) return;
		if (!container.isConnected) {
			handle.dispose();
			return;
		}
		rafId = requestAnimationFrame(animate);
		if (paused || document.hidden) {
			lastTime = now;
			return;
		}

		const dt = Math.min((now - lastTime) / 1000, 0.05);
		lastTime = now;
		elapsed += dt;

		const st = callbacks.getState();
		const rms = computeRms(st.analyser, st.playing);

		// Disc spin speed
		const targetSpeed = st.playing ? (reducedMotion ? 0.8 : 2.2) : 0;
		discSpeed += (targetSpeed - discSpeed) * Math.min(1, dt * 4.5);
		discGroup.rotation.y -= discSpeed * dt;

		// Lid spring animation (-100 deg open)
		const targetLid = lidOpen ? (-100 * Math.PI) / 180 : 0;
		const springK = 140;
		const damping = 16;
		const force = (targetLid - lidAngle) * springK - lidVelocity * damping;
		lidVelocity += force * dt;
		lidAngle += lidVelocity * dt;
		lidPivot.rotation.x = lidAngle;

		// Button press & hover feedback
		for (const btn of buttonAnims.values()) {
			if (btn.press > 0) {
				btn.press = Math.max(0, btn.press - dt * 5.2);
			}
			const p = Math.sin(btn.press * Math.PI);
			const targetY = btn.baseY + (btn.hover ? 0.02 : 0) - p * 0.04;
			btn.mesh.position.y += (targetY - btn.mesh.position.y) * Math.min(1, dt * 18);
			const sy = 1 - p * 0.08;
			btn.mesh.scale.set(1, sy, 1);
		}

		// Volume knob rotation
		knobGroup.rotation.z = -(st.volume - 0.5) * 2.4;

		// Floating motion & contact shadow
		const floatY = reducedMotion ? 0 : Math.sin(elapsed * 1.2) * 0.04;
		playerGroup.position.y = floatY;
		playerGroup.rotation.z = reducedMotion
			? 0
			: Math.sin(elapsed * 0.9) * 0.012;
		const shadowScale = 1 - floatY * 1.1;
		shadowPlane.scale.set(shadowScale, shadowScale, 1);
		shadowMat.opacity = 0.78 - floatY * 1.6;

		// Mist sprites (light vs dark mode opacity)
		const isDark = document.documentElement.classList.contains("dark");
		const mistOpacity = isDark ? 0.12 : 0.25;
		for (const m of mistSprites) {
			m.sprite.material.opacity = mistOpacity;
			if (!reducedMotion) {
				m.sprite.position.x =
					m.baseX + Math.sin(elapsed * m.speed + m.phase) * 0.28;
				m.sprite.position.z =
					m.baseZ + Math.cos(elapsed * m.speed * 0.8 + m.phase) * 0.22;
				m.sprite.position.y =
					m.baseY + Math.sin(elapsed * 0.7 + m.phase) * 0.03;
			}
		}

		// Floating music notes while playing
		if (st.playing && !reducedMotion) {
			noteSpawnAccum += dt;
			if (noteSpawnAccum >= 0.6) {
				noteSpawnAccum = 0;
				spawnNote();
			}
		}
		for (let i = notes.length - 1; i >= 0; i--) {
			const n = notes[i];
			n.age += dt;
			if (n.age >= n.life) {
				scene.remove(n.sprite);
				n.sprite.material.dispose();
				notes.splice(i, 1);
				continue;
			}
			n.sprite.position.y += n.vy * dt;
			n.sprite.position.x +=
				(n.vx + Math.sin(n.age * 4 + n.phase) * 0.16) * dt;
			const fade = 1 - Math.pow(n.age / n.life, 1.8);
			n.sprite.material.opacity = fade;
			const pulse = n.baseScale * (1 + rms * 0.35);
			n.sprite.scale.set(pulse, pulse, 1);
		}

		// Idle camera return after 3s
		if (!isUserOrbiting && now - lastControlInteraction > 3000) {
			camera.position.lerp(defaultCamPos, Math.min(1, dt * 1.8));
			controls.target.lerp(camTarget, Math.min(1, dt * 1.8));
		}
		controls.update();

		// Update LCD at ~20fps
		lcdDrawTimer += dt;
		if (lcdDrawTimer >= 0.05) {
			lcdDrawTimer = 0;
			drawLcd(now, rms);
		}

		renderer.render(scene, camera);
	};

	drawLcd(performance.now(), 0);
	rafId = requestAnimationFrame(animate);

	const handle: AlbumSceneHandle = {
		setLidOpen(open: boolean) {
			lidOpen = open;
		},
		isLidOpen() {
			return lidOpen;
		},
		triggerButtonPress(name) {
			const btn = buttonAnims.get(name);
			if (btn) btn.press = 1;
		},
		showVolumeHud(vol: number) {
			volHudValue = vol;
			volHudUntil = performance.now() + 1500;
		},
		resize() {
			if (disposed) return;
			const w = Math.max(container.clientWidth, 1);
			const h = Math.max(container.clientHeight, 1);
			camera.aspect = w / h;
			camera.updateProjectionMatrix();
			renderer.setSize(w, h);
		},
		setPaused(p: boolean) {
			paused = p;
		},
		dispose() {
			if (disposed) return;
			disposed = true;
			cancelAnimationFrame(rafId);

			renderer.domElement.removeEventListener("pointermove", onPointerMove);
			renderer.domElement.removeEventListener("pointerdown", onPointerDown);
			renderer.domElement.removeEventListener("pointerup", onPointerUp);
			renderer.domElement.removeEventListener("pointerleave", onPointerLeave);

			controls.dispose();
			for (const n of notes) {
				scene.remove(n.sprite);
				n.sprite.material.dispose();
			}
			notes.length = 0;

			for (const d of disposables) {
				d.dispose();
			}
			renderer.dispose();
			if (renderer.domElement.parentNode === container) {
				container.removeChild(renderer.domElement);
			}
		},
	};

	return handle;
}
