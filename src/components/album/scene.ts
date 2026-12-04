import type * as THREE_NS from "three";
import type { OrbitControls as OrbitControlsType } from "three/examples/jsm/controls/OrbitControls.js";
import type { Track } from "@/data/album";
import { formatDuration } from "@/scripts/album-player";

export const PALETTE = {
	INK: "#2B3631",
	WALL_WHITE: "#F1F0EC",
	WINDOW_WHITE: "#FFFFFF",
	DESK_WHITE: "#F6F5F1",
	OAK_LIGHT: "#DCC4A4",
	OAK_GRAIN: "#C5A27B",
	BODY_FOG: "#F3F4EF",
	BODY_SHADOW: "#CFD6D1",
	TRAY_DARK: "#24332D",
	WOOD_BASE: "#C08552",
	WOOD_DARK: "#9A5E36",
	WOOD_HIGHLIGHT: "#D9A274",
	EMERALD: "#5FA383",
	EMERALD_LIGHT: "#A8D5BF",
	CREAM_BTN: "#F5EFE4",
	LCD_BG: "#13201B",
	LCD_TEXT: "#9FF2C8",
	PAPER: "#FAF7F0",
	LEAF: "#6FA185",
	POT_CREAM: "#F4F1EA",
	NOTEBOOK_COVER: "#546B5E",
} as const;

export type CameraPreset =
	| "overview"
	| "cd"
	| "frame"
	| "notebook"
	| "monitor";

export type HitTarget =
	| "btn-eject"
	| "btn-prev"
	| "btn-play"
	| "btn-next"
	| "btn-loop"
	| "knob"
	| "lid"
	| "disc"
	| "prop-frame"
	| "prop-notebook"
	| "prop-monitor"
	| "prop-cup";

export interface SceneState {
	playing: boolean;
	trackNo: number;
	trackTitle: string;
	vocal: string;
	albumTitle: string;
	time: number;
	duration: number;
	volume: number;
	loop: "all" | "one";
	analyser: AnalyserNode | null;
	tracks: Track[];
	activeLyricLine: string;
	currentLyrics: string;
}

export interface SceneCallbacks {
	onHit: (target: HitTarget) => void;
	onVolumeDrag: (delta: number) => void;
	onPresetChange?: (preset: CameraPreset) => void;
	onNotebookPageChange?: (page: number, total: number) => void;
	getState: () => SceneState;
}

export interface DeskSceneHandle {
	setPreset: (preset: CameraPreset) => void;
	getPreset: () => CameraPreset;
	setLidOpen: (open: boolean) => void;
	isLidOpen: () => boolean;
	triggerButtonPress: (
		name: "btn-eject" | "btn-prev" | "btn-play" | "btn-next" | "btn-loop",
	) => void;
	showVolumeHud: (vol: number) => void;
	setNotebookPage: (page: number) => void;
	getNotebookPageCount: () => number;
	triggerCupPulse: () => void;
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

interface CupMist {
	sprite: THREE_NS.Sprite;
	baseX: number;
	baseY: number;
	baseZ: number;
	speed: number;
	phase: number;
}

function paginateLyrics(lyrics: string, linesPerPage = 11): string[][] {
	const rawLines = lyrics.split("\n").map((l) => l.trimEnd());
	const wrapped: string[] = [];
	for (const line of rawLines) {
		if (line.length <= 18) {
			wrapped.push(line);
		} else {
			for (let i = 0; i < line.length; i += 17) {
				wrapped.push(line.slice(i, i + 17));
			}
		}
	}
	while (wrapped.length > 0 && wrapped[0].trim() === "") wrapped.shift();
	while (wrapped.length > 0 && wrapped[wrapped.length - 1].trim() === "") {
		wrapped.pop();
	}
	if (wrapped.length === 0) return [[""]];

	const pages: string[][] = [];
	let current: string[] = [];
	for (const line of wrapped) {
		if (current.length === 0 && line.trim() === "") continue;
		current.push(line);
		if (current.length >= linesPerPage) {
			pages.push(current);
			current = [];
		}
	}
	if (current.length > 0) {
		pages.push(current);
	}
	return pages.length > 0 ? pages : [[""]];
}

export async function createDeskScene(
	container: HTMLElement,
	urls: { discUrl: string; coverUrl: string },
	callbacks: SceneCallbacks,
): Promise<DeskSceneHandle> {
	const [THREE, { OrbitControls }, { RoundedBoxGeometry }] = await Promise.all(
		[
			import("three"),
			import("three/examples/jsm/controls/OrbitControls.js"),
			import("three/examples/jsm/geometries/RoundedBoxGeometry.js"),
		],
	);

	const disposables: { dispose: () => void }[] = [];
	const trackRes = <T extends { dispose: () => void }>(item: T): T => {
		disposables.push(item);
		return item;
	};

	const reducedMotion = window.matchMedia(
		"(prefers-reduced-motion: reduce)",
	).matches;

	const width = Math.max(container.clientWidth, 1);
	const height = Math.max(container.clientHeight, 1);
	const isNarrow = () =>
		container.clientWidth / Math.max(container.clientHeight, 1) < 0.9;

	const renderer = new THREE.WebGLRenderer({
		antialias: true,
		alpha: true,
		powerPreference: "high-performance",
	});
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
	renderer.setSize(width, height);
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = THREE.PCFSoftShadowMap;
	renderer.toneMapping = THREE.ACESFilmicToneMapping;
	renderer.toneMappingExposure = 1.04;
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	renderer.domElement.style.display = "block";
	renderer.domElement.style.width = "100%";
	renderer.domElement.style.height = "100%";
	renderer.domElement.style.touchAction = "none";
	container.appendChild(renderer.domElement);

	const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

	const scene = new THREE.Scene();
	scene.fog = new THREE.FogExp2(0xedf3f0, 0.008);

	// Camera presets: strict non-overlapping 5-object layout
	const PRESETS_DESKTOP: Record<
		CameraPreset,
		{ pos: [number, number, number]; target: [number, number, number] }
	> = {
		overview: { pos: [0.0, 4.4, 11.4], target: [0.0, 1.15, -0.35] },
		cd: { pos: [-2.35, 2.35, 4.75], target: [-3.4, 0.35, 1.45] },
		frame: { pos: [-3.15, 1.45, 2.55], target: [-4.6, 1.05, -1.6] },
		notebook: { pos: [2.75, 4.1, 3.85], target: [3.2, 0.08, 1.25] },
		monitor: { pos: [0.0, 2.25, 3.35], target: [0.0, 2.25, -2.2] },
	};

	const PRESETS_MOBILE: Record<
		CameraPreset,
		{ pos: [number, number, number]; target: [number, number, number] }
	> = {
		overview: { pos: [0.0, 6.4, 17.4], target: [-0.15, 1.05, -0.2] },
		cd: { pos: [-2.15, 2.75, 5.5], target: [-3.4, 0.35, 1.45] },
		frame: { pos: [-2.65, 1.6, 3.45], target: [-4.6, 1.05, -1.6] },
		notebook: { pos: [2.65, 4.65, 4.45], target: [3.2, 0.08, 1.25] },
		monitor: { pos: [0.0, 2.35, 4.95], target: [0.0, 2.25, -2.2] },
	};

	let currentPreset: CameraPreset = "overview";
	const getPresetPose = (preset: CameraPreset) =>
		isNarrow() ? PRESETS_MOBILE[preset] : PRESETS_DESKTOP[preset];

	const computeFov = (preset: CameraPreset) => {
		const aspect =
			container.clientWidth / Math.max(container.clientHeight, 1);
		if (aspect >= 0.9) return 34;
		if (preset === "overview") {
			const needed =
				(2 * Math.atan(0.35 / Math.max(aspect, 0.36)) * 180) / Math.PI;
			return Math.min(68, Math.max(50, Math.round(needed)));
		}
		return 48;
	};

	const camera = new THREE.PerspectiveCamera(
		computeFov("overview"),
		width / height,
		0.1,
		70,
	);
	const initialPose = getPresetPose("overview");
	camera.position.set(...initialPose.pos);

	const controls: OrbitControlsType = new OrbitControls(
		camera,
		renderer.domElement,
	);
	controls.target.set(...initialPose.target);
	controls.enableZoom = false;
	controls.enablePan = false;
	controls.enableDamping = true;
	controls.dampingFactor = 0.08;
	controls.minPolarAngle = 0.42;
	controls.maxPolarAngle = 1.4;
	controls.minAzimuthAngle = -0.65;
	controls.maxAzimuthAngle = 0.65;
	controls.update();

	let transitionActive = false;
	const targetCamPos = new THREE.Vector3(...initialPose.pos);
	const targetCamLook = new THREE.Vector3(...initialPose.target);

	let lastControlInteraction = performance.now();
	let isUserOrbiting = false;
	controls.addEventListener("start", () => {
		isUserOrbiting = true;
		transitionActive = false;
		lastControlInteraction = performance.now();
	});
	controls.addEventListener("end", () => {
		isUserOrbiting = false;
		lastControlInteraction = performance.now();
	});

	// Soft key directional light + clean sky hemisphere fill
	const keyLight = new THREE.DirectionalLight(0xfffdf8, 1.85);
	keyLight.position.set(-5, 9, 6);
	keyLight.castShadow = true;
	keyLight.shadow.mapSize.set(2048, 2048);
	keyLight.shadow.camera.left = -9;
	keyLight.shadow.camera.right = 9;
	keyLight.shadow.camera.top = 7;
	keyLight.shadow.camera.bottom = -7;
	keyLight.shadow.camera.near = 1;
	keyLight.shadow.camera.far = 26;
	keyLight.shadow.bias = -0.0005;
	keyLight.shadow.normalBias = 0.02;
	scene.add(keyLight);

	const hemiLight = new THREE.HemisphereLight(0xffffff, 0xdce3df, 1.05);
	scene.add(hemiLight);

	// Clean matte PBR material helper (Henry Heffernan inspired minimalism)
	const makeStdMat = (
		color: string,
		opts: {
			map?: THREE_NS.Texture;
			roughness?: number;
			metalness?: number;
		} = {},
	): THREE_NS.MeshStandardMaterial => {
		return trackRes(
			new THREE.MeshStandardMaterial({
				color: opts.map ? 0xffffff : color,
				map: opts.map ?? null,
				roughness: opts.roughness ?? 0.85,
				metalness: opts.metalness ?? 0.02,
			}),
		);
	};

	const setShadowFlags = (
		mesh: THREE_NS.Mesh,
		cast = true,
		receive = true,
	): THREE_NS.Mesh => {
		mesh.castShadow = cast;
		mesh.receiveShadow = receive;
		return mesh;
	};

	const interactiveMeshes: THREE_NS.Object3D[] = [];
	const registerHit = (obj: THREE_NS.Object3D, name: HitTarget): void => {
		obj.name = name;
		interactiveMeshes.push(obj);
	};

	// Subtle walnut wood texture for CD player side bar
	const woodCanvas = document.createElement("canvas");
	woodCanvas.width = 512;
	woodCanvas.height = 512;
	const wctx = woodCanvas.getContext("2d");
	if (wctx) {
		wctx.fillStyle = PALETTE.WOOD_BASE;
		wctx.fillRect(0, 0, 512, 512);
		const stripes = [
			{ x: 42, w: 24, amp: 12, freq: 0.018, color: PALETTE.WOOD_DARK },
			{ x: 124, w: 16, amp: 9, freq: 0.024, color: PALETTE.WOOD_HIGHLIGHT },
			{ x: 212, w: 28, amp: 14, freq: 0.015, color: PALETTE.WOOD_DARK },
			{ x: 304, w: 18, amp: 10, freq: 0.022, color: PALETTE.WOOD_HIGHLIGHT },
			{ x: 392, w: 24, amp: 12, freq: 0.017, color: PALETTE.WOOD_DARK },
			{ x: 462, w: 14, amp: 8, freq: 0.025, color: PALETTE.WOOD_HIGHLIGHT },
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
	}
	const woodTex = trackRes(new THREE.CanvasTexture(woodCanvas));
	woodTex.colorSpace = THREE.SRGBColorSpace;
	woodTex.anisotropy = 4;

	// Light oak grain texture for picture frame & coaster
	const oakCanvas = document.createElement("canvas");
	oakCanvas.width = 256;
	oakCanvas.height = 256;
	const octx = oakCanvas.getContext("2d");
	if (octx) {
		octx.fillStyle = PALETTE.OAK_LIGHT;
		octx.fillRect(0, 0, 256, 256);
		octx.fillStyle = PALETTE.OAK_GRAIN;
		for (let i = 0; i < 8; i++) {
			const bx = i * 34 + 8;
			octx.beginPath();
			for (let y = 0; y <= 256; y += 12) {
				const px = bx + Math.sin(y * 0.03 + i) * 4;
				if (y === 0) octx.moveTo(px, y);
				else octx.lineTo(px, y);
			}
			for (let y = 256; y >= 0; y -= 12) {
				const px = bx + 5 + Math.sin(y * 0.03 + i) * 4;
				octx.lineTo(px, y);
			}
			octx.closePath();
			octx.fill();
		}
	}
	const oakTex = trackRes(new THREE.CanvasTexture(oakCanvas));
	oakTex.colorSpace = THREE.SRGBColorSpace;
	oakTex.anisotropy = 4;

	const texLoader = new THREE.TextureLoader();

	// ============================================================
	// MINIMALIST WHITE WALL, LARGE WINDOW, SILL & DESK (y = 0)
	// ============================================================
	const wallMat = makeStdMat(PALETTE.WALL_WHITE, { roughness: 0.92 });
	const wallPanels: { size: [number, number, number]; pos: [number, number, number] }[] = [
		{ size: [22, 2.4, 0.35], pos: [0, -0.1, -4.5] },
		{ size: [22, 4.0, 0.35], pos: [0, 9.6, -4.5] },
		{ size: [4.5, 9.0, 0.35], pos: [-8.75, 4.3, -4.5] },
		{ size: [4.5, 9.0, 0.35], pos: [8.75, 4.3, -4.5] },
	];
	for (const wp of wallPanels) {
		const m = new THREE.Mesh(
			trackRes(new THREE.BoxGeometry(...wp.size)),
			wallMat,
		);
		m.position.set(...wp.pos);
		m.receiveShadow = true;
		scene.add(m);
	}

	// Clean white windowsill (y = 1.1 top, z = -4.15)
	const sillMesh = setShadowFlags(
		new THREE.Mesh(
			trackRes(new THREE.BoxGeometry(13.4, 0.18, 0.9)),
			makeStdMat(PALETTE.WINDOW_WHITE, { roughness: 0.8 }),
		),
	);
	sillMesh.position.set(0, 1.01, -4.15);
	scene.add(sillMesh);

	// Minimalist white window frame + 1 slim central mullion
	const winMat = makeStdMat(PALETTE.WINDOW_WHITE, { roughness: 0.8 });
	const winBars: { size: [number, number, number]; pos: [number, number, number] }[] = [
		{ size: [13.0, 0.16, 0.16], pos: [0, 1.18, -4.45] },
		{ size: [13.0, 0.18, 0.16], pos: [0, 7.52, -4.45] },
		{ size: [0.18, 6.5, 0.16], pos: [-6.41, 4.35, -4.45] },
		{ size: [0.18, 6.5, 0.16], pos: [6.41, 4.35, -4.45] },
		{ size: [0.1, 6.3, 0.12], pos: [0, 4.35, -4.45] },
	];
	for (const wb of winBars) {
		const bar = setShadowFlags(
			new THREE.Mesh(trackRes(new THREE.BoxGeometry(...wb.size)), winMat),
		);
		bar.position.set(...wb.pos);
		scene.add(bar);
	}

	// Smooth sky gradient outside window (no cartoon clouds or trees)
	const skyCanvas = document.createElement("canvas");
	skyCanvas.width = 512;
	skyCanvas.height = 512;
	const skyCtx = skyCanvas.getContext("2d");
	if (skyCtx) {
		const skyGrad = skyCtx.createLinearGradient(0, 0, 0, 512);
		skyGrad.addColorStop(0, "#C5E1F2");
		skyGrad.addColorStop(1, "#EDF6FA");
		skyCtx.fillStyle = skyGrad;
		skyCtx.fillRect(0, 0, 512, 512);
	}
	const skyTex = trackRes(new THREE.CanvasTexture(skyCanvas));
	skyTex.colorSpace = THREE.SRGBColorSpace;
	const skyPlane = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(15.0, 8.2)),
		trackRes(
			new THREE.MeshBasicMaterial({
				map: skyTex,
				fog: false,
				toneMapped: false,
			}),
		),
	);
	skyPlane.position.set(0, 4.35, -4.9);
	skyPlane.raycast = () => {};
	scene.add(skyPlane);

	// Single minimalist potted sage plant on left windowsill (y = 1.1)
	const sillPlant = new THREE.Group();
	sillPlant.position.set(-4.8, 1.1, -4.1);
	const potMesh = setShadowFlags(
		new THREE.Mesh(
			trackRes(new THREE.CylinderGeometry(0.32, 0.24, 0.44, 24)),
			makeStdMat(PALETTE.POT_CREAM, { roughness: 0.88 }),
		),
	);
	potMesh.position.y = 0.22;
	sillPlant.add(potMesh);

	const leafMat = makeStdMat(PALETTE.LEAF, { roughness: 0.82 });
	const leafSpecs = [
		{ x: 0, y: 0.62, z: 0, rz: 0.12, rx: 0.08, s: 1.0 },
		{ x: -0.15, y: 0.56, z: 0.08, rz: 0.42, rx: 0.22, s: 0.85 },
		{ x: 0.15, y: 0.55, z: -0.06, rz: -0.38, rx: -0.18, s: 0.88 },
	];
	for (const lf of leafSpecs) {
		const leaf = setShadowFlags(
			new THREE.Mesh(
				trackRes(new THREE.ConeGeometry(0.14, 0.42, 8)),
				leafMat,
			),
		);
		leaf.position.set(lf.x, lf.y, lf.z);
		leaf.rotation.set(lf.rx, 0, lf.rz);
		leaf.scale.set(lf.s, lf.s, lf.s * 0.45);
		sillPlant.add(leaf);
	}
	scene.add(sillPlant);

	// Spacious clean white bedroom desk (20 x 0.3 x 9) with top at y = 0
	const deskMesh = new THREE.Mesh(
		trackRes(new THREE.BoxGeometry(20.0, 0.3, 9.0)),
		makeStdMat(PALETTE.DESK_WHITE, { roughness: 0.88 }),
	);
	deskMesh.position.set(0, -0.15, 0);
	deskMesh.receiveShadow = true;
	scene.add(deskMesh);

	const deskTrim = new THREE.Mesh(
		trackRes(new THREE.BoxGeometry(20.0, 0.3, 0.06)),
		makeStdMat(PALETTE.OAK_LIGHT, { roughness: 0.82 }),
	);
	deskTrim.position.set(0, -0.15, 4.52);
	deskTrim.receiveShadow = true;
	scene.add(deskTrim);

	// ============================================================
	// PROP 1: 24" MINIMALIST WHITE MONITOR (x = 0, z = -2.2)
	// ============================================================
	const monitorGroup = new THREE.Group();
	monitorGroup.position.set(0.0, 0, -2.2);
	scene.add(monitorGroup);

	const monBase = setShadowFlags(
		new THREE.Mesh(
			trackRes(new THREE.BoxGeometry(1.6, 0.05, 1.05)),
			makeStdMat(PALETTE.BODY_FOG, { roughness: 0.78 }),
		),
	);
	monBase.position.set(0, 0.025, 0);
	registerHit(monBase, "prop-monitor");
	monitorGroup.add(monBase);

	const monNeck = setShadowFlags(
		new THREE.Mesh(
			trackRes(new THREE.BoxGeometry(0.24, 1.1, 0.14)),
			makeStdMat(PALETTE.BODY_FOG, { roughness: 0.78 }),
		),
	);
	monNeck.position.set(0, 0.6, -0.18);
	registerHit(monNeck, "prop-monitor");
	monitorGroup.add(monNeck);

	const monCasing = setShadowFlags(
		new THREE.Mesh(
			trackRes(new RoundedBoxGeometry(4.8, 2.85, 0.14, 3, 0.05)),
			makeStdMat(PALETTE.WINDOW_WHITE, { roughness: 0.76 }),
		),
	);
	monCasing.position.set(0, 2.28, 0);
	registerHit(monCasing, "prop-monitor");
	monitorGroup.add(monCasing);

	const monBezel = new THREE.Mesh(
		trackRes(new THREE.BoxGeometry(4.66, 2.71, 0.02)),
		makeStdMat(PALETTE.TRAY_DARK, { roughness: 0.85 }),
	);
	monBezel.position.set(0, 2.28, 0.068);
	registerHit(monBezel, "prop-monitor");
	monitorGroup.add(monBezel);

	const monCanvas = document.createElement("canvas");
	monCanvas.width = 960;
	monCanvas.height = 560;
	const monCtx = monCanvas.getContext("2d");
	const monTex = trackRes(new THREE.CanvasTexture(monCanvas));
	monTex.colorSpace = THREE.SRGBColorSpace;
	monTex.anisotropy = maxAniso;

	const monScreen = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(4.58, 2.64)),
		trackRes(new THREE.MeshBasicMaterial({ map: monTex, toneMapped: false })),
	);
	monScreen.position.set(0, 2.28, 0.08);
	registerHit(monScreen, "prop-monitor");
	monitorGroup.add(monScreen);

	// ============================================================
	// PROP 2: LIGHT-OAK COVER FRAME (x = -4.6, z = -1.6)
	// ============================================================
	const frameRoot = new THREE.Group();
	frameRoot.position.set(-4.6, 0, -1.6);
	frameRoot.rotation.y = 0.25;
	scene.add(frameRoot);

	const frameTilt = new THREE.Group();
	frameTilt.position.set(0, 1.04, 0);
	frameTilt.rotation.x = -0.14;
	frameRoot.add(frameTilt);

	const frameOuter = setShadowFlags(
		new THREE.Mesh(
			trackRes(new RoundedBoxGeometry(2.1, 2.1, 0.12, 3, 0.04)),
			makeStdMat(PALETTE.OAK_LIGHT, { map: oakTex, roughness: 0.82 }),
		),
	);
	registerHit(frameOuter, "prop-frame");
	frameTilt.add(frameOuter);

	const matBoard = new THREE.Mesh(
		trackRes(new THREE.BoxGeometry(1.84, 1.84, 0.02)),
		makeStdMat(PALETTE.WINDOW_WHITE, { roughness: 0.9 }),
	);
	matBoard.position.set(0, 0, 0.056);
	registerHit(matBoard, "prop-frame");
	frameTilt.add(matBoard);

	const coverTex = trackRes(texLoader.load(urls.coverUrl));
	coverTex.colorSpace = THREE.SRGBColorSpace;
	coverTex.anisotropy = maxAniso;

	const coverPlane = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(1.62, 1.62)),
		trackRes(
			new THREE.MeshBasicMaterial({ map: coverTex, toneMapped: false }),
		),
	);
	coverPlane.position.set(0, 0.03, 0.068);
	registerHit(coverPlane, "prop-frame");
	frameTilt.add(coverPlane);

	const frameSheen = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(0.14, 1.78)),
		trackRes(
			new THREE.MeshBasicMaterial({
				color: 0xffffff,
				transparent: true,
				opacity: 0.12,
				depthWrite: false,
				toneMapped: false,
			}),
		),
	);
	frameSheen.position.set(-0.32, 0.02, 0.072);
	frameSheen.rotation.z = -0.52;
	frameSheen.raycast = () => {};
	frameTilt.add(frameSheen);

	const plaqueCanvas = document.createElement("canvas");
	plaqueCanvas.width = 256;
	plaqueCanvas.height = 48;
	const pctx = plaqueCanvas.getContext("2d");
	if (pctx) {
		pctx.fillStyle = PALETTE.TRAY_DARK;
		pctx.fillRect(0, 0, 256, 48);
		pctx.fillStyle = PALETTE.LCD_TEXT;
		pctx.font = 'bold 22px "Noto Serif SC", serif';
		pctx.textAlign = "center";
		pctx.textBaseline = "middle";
		pctx.fillText("观 山 杯 · 诗 岸", 128, 25);
	}
	const plaqueTex = trackRes(new THREE.CanvasTexture(plaqueCanvas));
	plaqueTex.colorSpace = THREE.SRGBColorSpace;
	const plaqueMesh = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(0.76, 0.14)),
		trackRes(
			new THREE.MeshBasicMaterial({ map: plaqueTex, toneMapped: false }),
		),
	);
	plaqueMesh.position.set(0, -0.85, 0.07);
	registerHit(plaqueMesh, "prop-frame");
	frameTilt.add(plaqueMesh);

	// Kickstand leg cleanly reaching y = 0 without piercing desk
	const fLeg = setShadowFlags(
		new THREE.Mesh(
			trackRes(new THREE.BoxGeometry(0.2, 1.14, 0.08)),
			makeStdMat(PALETTE.OAK_GRAIN, { roughness: 0.85 }),
		),
	);
	fLeg.position.set(0, 0.52, -0.29);
	fLeg.rotation.x = 0.42;
	registerHit(fLeg, "prop-frame");
	frameRoot.add(fLeg);

	// ============================================================
	// PROP 3: WOODEN CD PLAYER (x = -3.4, z = 1.45, clean PBR)
	// ============================================================
	const playerGroup = new THREE.Group();
	const playerBaseY = 0.295; // feet bottom at 0.295 - 0.295 = 0.0
	playerGroup.position.set(-3.4, playerBaseY, 1.45);
	playerGroup.rotation.y = 0.12;
	scene.add(playerGroup);

	const bodyOffsetX = -0.25;
	const woodOffsetX = 1.025;
	const discX = -0.25;
	const discZ = 0.0;

	const bodyMesh = setShadowFlags(
		new THREE.Mesh(
			trackRes(new RoundedBoxGeometry(2.05, 0.48, 1.95, 4, 0.1)),
			makeStdMat(PALETTE.BODY_FOG, { roughness: 0.8 }),
		),
	);
	bodyMesh.position.set(bodyOffsetX, 0, 0);
	playerGroup.add(bodyMesh);

	// 4 feet resting cleanly at y = 0
	const footGeo = trackRes(new THREE.CylinderGeometry(0.1, 0.11, 0.06, 16));
	const footMat = makeStdMat(PALETTE.TRAY_DARK, { roughness: 0.85 });
	const footCoords: [number, number][] = [
		[-1.05, -0.74],
		[1.05, -0.74],
		[-1.05, 0.74],
		[1.05, 0.74],
	];
	for (const [fx, fz] of footCoords) {
		const foot = setShadowFlags(new THREE.Mesh(footGeo, footMat));
		foot.position.set(fx, -0.265, fz);
		playerGroup.add(foot);
	}

	// Recessed disc well
	const wellMesh = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.72, 0.73, 0.02, 48)),
		makeStdMat(PALETTE.TRAY_DARK, { roughness: 0.85 }),
	);
	wellMesh.position.set(discX, 0.238, discZ);
	wellMesh.receiveShadow = true;
	playerGroup.add(wellMesh);

	// Disc
	const discGroup = new THREE.Group();
	discGroup.position.set(discX, 0.258, discZ);
	playerGroup.add(discGroup);

	const discBase = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.64, 0.64, 0.016, 48)),
		makeStdMat(PALETTE.BODY_FOG, { roughness: 0.65 }),
	);
	registerHit(discBase, "disc");
	discGroup.add(discBase);

	const discArtTex = trackRes(texLoader.load(urls.discUrl));
	discArtTex.colorSpace = THREE.SRGBColorSpace;
	discArtTex.anisotropy = 4;

	const discTop = new THREE.Mesh(
		trackRes(new THREE.CircleGeometry(0.635, 48)),
		trackRes(
			new THREE.MeshBasicMaterial({ map: discArtTex, toneMapped: false }),
		),
	);
	discTop.rotation.x = -Math.PI / 2;
	discTop.position.y = 0.009;
	registerHit(discTop, "disc");
	discGroup.add(discTop);

	// Iridescent sectors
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
	const holoTex = trackRes(new THREE.CanvasTexture(holoCanvas));
	holoTex.colorSpace = THREE.SRGBColorSpace;
	const holoRing = new THREE.Mesh(
		trackRes(new THREE.RingGeometry(0.49, 0.635, 48)),
		trackRes(
			new THREE.MeshBasicMaterial({
				map: holoTex,
				transparent: true,
				opacity: 0.32,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
				toneMapped: false,
			}),
		),
	);
	holoRing.rotation.x = -Math.PI / 2;
	holoRing.position.y = 0.011;
	holoRing.raycast = () => {};
	discGroup.add(holoRing);

	// Emerald hub
	const hubMesh = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.1, 0.11, 0.045, 24)),
		makeStdMat(PALETTE.EMERALD, { roughness: 0.6 }),
	);
	hubMesh.position.y = 0.016;
	registerHit(hubMesh, "disc");
	discGroup.add(hubMesh);

	const spindleMesh = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.035, 0.035, 0.055, 16)),
		makeStdMat(PALETTE.TRAY_DARK, { roughness: 0.8 }),
	);
	spindleMesh.position.y = 0.018;
	discGroup.add(spindleMesh);

	// Walnut wood bar
	const woodMesh = setShadowFlags(
		new THREE.Mesh(
			trackRes(new RoundedBoxGeometry(0.5, 0.56, 1.95, 4, 0.08)),
			makeStdMat(PALETTE.WOOD_BASE, { map: woodTex, roughness: 0.78 }),
		),
	);
	woodMesh.position.set(woodOffsetX, 0.04, 0);
	playerGroup.add(woodMesh);

	// 5 Buttons on wood bar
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
		const t = trackRes(new THREE.CanvasTexture(c));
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
		{ name: "btn-eject", z: -0.7, r: 0.1, color: PALETTE.CREAM_BTN, icon: "eject" },
		{ name: "btn-prev", z: -0.37, r: 0.1, color: PALETTE.CREAM_BTN, icon: "prev" },
		{ name: "btn-play", z: 0.0, r: 0.145, color: PALETTE.EMERALD, icon: "play" },
		{ name: "btn-next", z: 0.37, r: 0.1, color: PALETTE.CREAM_BTN, icon: "next" },
		{ name: "btn-loop", z: 0.7, r: 0.1, color: PALETTE.CREAM_BTN, icon: "loop" },
	];

	const buttonAnims = new Map<string, ButtonAnim>();
	const baseBtnY = 0.335;
	for (const spec of buttonSpecs) {
		const btnGroup = new THREE.Group();
		btnGroup.position.set(woodOffsetX, baseBtnY, spec.z);

		const capMesh = setShadowFlags(
			new THREE.Mesh(
				trackRes(new THREE.CylinderGeometry(spec.r, spec.r * 1.04, 0.07, 24)),
				makeStdMat(spec.color, { roughness: 0.75 }),
			),
		);
		registerHit(capMesh, spec.name);
		btnGroup.add(capMesh);

		const decalMesh = new THREE.Mesh(
			trackRes(new THREE.CircleGeometry(spec.r * 0.85, 24)),
			trackRes(
				new THREE.MeshBasicMaterial({
					map: drawButtonIcon(spec.icon, spec.color),
					toneMapped: false,
				}),
			),
		);
		decalMesh.rotation.x = -Math.PI / 2;
		decalMesh.position.y = 0.036;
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

	// Volume knob
	const knobGroup = new THREE.Group();
	knobGroup.position.set(woodOffsetX, 0.02, 0.99);
	const knobMesh = setShadowFlags(
		new THREE.Mesh(
			trackRes(new THREE.CylinderGeometry(0.145, 0.145, 0.11, 24)),
			makeStdMat(PALETTE.CREAM_BTN, { roughness: 0.78 }),
		),
	);
	knobMesh.rotation.x = Math.PI / 2;
	registerHit(knobMesh, "knob");
	knobGroup.add(knobMesh);

	const notchMesh = new THREE.Mesh(
		trackRes(new THREE.BoxGeometry(0.028, 0.075, 0.02)),
		makeStdMat(PALETTE.INK, { roughness: 0.8 }),
	);
	notchMesh.position.set(0, 0.06, 0.056);
	registerHit(notchMesh, "knob");
	knobGroup.add(notchMesh);
	playerGroup.add(knobGroup);

	// Front LCD
	const lcdCanvas = document.createElement("canvas");
	lcdCanvas.width = 512;
	lcdCanvas.height = 128;
	const lctx = lcdCanvas.getContext("2d");
	const lcdTex = trackRes(new THREE.CanvasTexture(lcdCanvas));
	lcdTex.colorSpace = THREE.SRGBColorSpace;

	const lcdBezel = new THREE.Mesh(
		trackRes(new RoundedBoxGeometry(1.06, 0.28, 0.04, 3, 0.03)),
		makeStdMat(PALETTE.TRAY_DARK, { roughness: 0.85 }),
	);
	lcdBezel.position.set(-0.56, 0.02, 0.97);
	playerGroup.add(lcdBezel);

	const lcdPlane = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(0.98, 0.22)),
		trackRes(
			new THREE.MeshBasicMaterial({ map: lcdTex, toneMapped: false }),
		),
	);
	lcdPlane.position.set(-0.56, 0.02, 0.992);
	playerGroup.add(lcdPlane);

	// Speaker grille decal
	const grilleCanvas = document.createElement("canvas");
	grilleCanvas.width = 256;
	grilleCanvas.height = 128;
	const gctx = grilleCanvas.getContext("2d");
	if (gctx) {
		gctx.fillStyle = PALETTE.BODY_FOG;
		gctx.fillRect(0, 0, 256, 128);
		for (let r = 0; r < 4; r++) {
			for (let c = 0; c < 10; c++) {
				const gx = 20 + c * 24;
				const gy = 22 + r * 28;
				gctx.beginPath();
				gctx.arc(gx, gy, 5.5, 0, Math.PI * 2);
				gctx.fillStyle = PALETTE.INK;
				gctx.fill();
			}
		}
	}
	const grilleTex = trackRes(new THREE.CanvasTexture(grilleCanvas));
	grilleTex.colorSpace = THREE.SRGBColorSpace;
	const grilleMesh = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(0.6, 0.24)),
		trackRes(
			new THREE.MeshBasicMaterial({ map: grilleTex, toneMapped: false }),
		),
	);
	grilleMesh.position.set(0.36, 0.02, 0.977);
	playerGroup.add(grilleMesh);

	// Clean, flush, wireframe-free glass flip lid (BoxGeometry 2.03 x 0.05 x 1.93)
	const lidPivot = new THREE.Group();
	lidPivot.position.set(bodyOffsetX, 0.245, -0.965);
	playerGroup.add(lidPivot);

	const lidW = 2.03;
	const lidH = 0.05;
	const lidD = 1.93;
	const lidMesh = new THREE.Mesh(
		trackRes(new THREE.BoxGeometry(lidW, lidH, lidD)),
		trackRes(
			new THREE.MeshPhysicalMaterial({
				color: PALETTE.EMERALD_LIGHT,
				transparent: true,
				opacity: 0.24,
				roughness: 0.08,
				metalness: 0.04,
				depthWrite: false,
			}),
		),
	);
	lidMesh.position.set(0, 0.025, lidD / 2);
	lidMesh.castShadow = false;
	registerHit(lidMesh, "lid");
	lidPivot.add(lidMesh);

	// Rear hinges
	const hingeGeo = trackRes(new THREE.BoxGeometry(0.16, 0.045, 0.08));
	const hingeMat = makeStdMat(PALETTE.TRAY_DARK, { roughness: 0.8 });
	for (const hx of [-0.8, 0.3]) {
		const hinge = setShadowFlags(new THREE.Mesh(hingeGeo, hingeMat));
		hinge.position.set(hx, 0.255, -0.955);
		playerGroup.add(hinge);
	}

	// Diagonal white specular highlights on lid
	const stripMat = trackRes(
		new THREE.MeshBasicMaterial({
			color: 0xffffff,
			transparent: true,
			opacity: 0.36,
			depthWrite: false,
			side: THREE.DoubleSide,
			toneMapped: false,
		}),
	);
	const strip1 = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(0.16, 1.5)),
		stripMat,
	);
	strip1.rotation.x = -Math.PI / 2;
	strip1.rotation.z = 0.62;
	strip1.position.set(-0.22, 0.052, lidD / 2 - 0.05);
	strip1.raycast = () => {};
	lidPivot.add(strip1);

	const strip2 = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(0.07, 1.35)),
		stripMat,
	);
	strip2.rotation.x = -Math.PI / 2;
	strip2.rotation.z = 0.62;
	strip2.position.set(0.04, 0.052, lidD / 2 + 0.04);
	strip2.raycast = () => {};
	lidPivot.add(strip2);

	// ============================================================
	// PROP 4: OPEN B5 LYRICS NOTEBOOK (x = 3.2, z = 1.25)
	// ============================================================
	const notebookGroup = new THREE.Group();
	notebookGroup.position.set(3.2, 0, 1.25);
	notebookGroup.rotation.y = -0.15;
	scene.add(notebookGroup);

	const nbCover = setShadowFlags(
		new THREE.Mesh(
			trackRes(new RoundedBoxGeometry(3.62, 0.06, 2.52, 3, 0.025)),
			makeStdMat(PALETTE.NOTEBOOK_COVER, { roughness: 0.88 }),
		),
	);
	nbCover.position.set(0, 0.03, 0);
	registerHit(nbCover, "prop-notebook");
	notebookGroup.add(nbCover);

	const nbPages = setShadowFlags(
		new THREE.Mesh(
			trackRes(new RoundedBoxGeometry(3.46, 0.05, 2.38, 3, 0.02)),
			makeStdMat(PALETTE.PAPER, { roughness: 0.92 }),
		),
	);
	nbPages.position.set(0, 0.075, 0);
	registerHit(nbPages, "prop-notebook");
	notebookGroup.add(nbPages);

	const nbCanvas = document.createElement("canvas");
	nbCanvas.width = 1024;
	nbCanvas.height = 768;
	const nctx = nbCanvas.getContext("2d");
	const nbTex = trackRes(new THREE.CanvasTexture(nbCanvas));
	nbTex.colorSpace = THREE.SRGBColorSpace;
	nbTex.anisotropy = maxAniso;

	const nbSurface = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(3.42, 2.34)),
		trackRes(new THREE.MeshBasicMaterial({ map: nbTex, toneMapped: false })),
	);
	nbSurface.rotation.x = -Math.PI / 2;
	nbSurface.position.set(0, 0.102, 0);
	registerHit(nbSurface, "prop-notebook");
	notebookGroup.add(nbSurface);

	const ribbonMesh = setShadowFlags(
		new THREE.Mesh(
			trackRes(new THREE.BoxGeometry(0.1, 0.015, 0.42)),
			makeStdMat(PALETTE.EMERALD, { roughness: 0.8 }),
		),
	);
	ribbonMesh.position.set(0.02, 0.008, 1.36);
	ribbonMesh.rotation.y = 0.08;
	registerHit(ribbonMesh, "prop-notebook");
	notebookGroup.add(ribbonMesh);

	const penGroup = new THREE.Group();
	penGroup.position.set(2.02, 0.05, 0.2);
	penGroup.rotation.y = 0.18;
	const penBody = setShadowFlags(
		new THREE.Mesh(
			trackRes(new THREE.CylinderGeometry(0.05, 0.05, 1.55, 12)),
			makeStdMat(PALETTE.WINDOW_WHITE, { roughness: 0.7 }),
		),
	);
	penBody.rotation.x = Math.PI / 2;
	penGroup.add(penBody);
	const penTip = setShadowFlags(
		new THREE.Mesh(
			trackRes(new THREE.ConeGeometry(0.05, 0.22, 12)),
			makeStdMat(PALETTE.EMERALD, { roughness: 0.65 }),
		),
	);
	penTip.rotation.x = Math.PI / 2;
	penTip.position.z = 0.88;
	penGroup.add(penTip);
	notebookGroup.add(penGroup);

	// ============================================================
	// PROP 5: GUANSHAN CUP (x = -0.45, z = 1.65, open clearance)
	// ============================================================
	const cupGroup = new THREE.Group();
	cupGroup.position.set(-0.45, 0, 1.65);
	scene.add(cupGroup);

	const coaster = setShadowFlags(
		new THREE.Mesh(
			trackRes(new THREE.CylinderGeometry(0.5, 0.52, 0.06, 28)),
			makeStdMat(PALETTE.OAK_LIGHT, { map: oakTex, roughness: 0.82 }),
		),
	);
	coaster.position.y = 0.03;
	registerHit(coaster, "prop-cup");
	cupGroup.add(coaster);

	const mtnGroup = new THREE.Group();
	mtnGroup.position.set(0, 0.07, 0);
	const mtnMain = new THREE.Mesh(
		trackRes(new THREE.ConeGeometry(0.25, 0.34, 6)),
		makeStdMat(PALETTE.EMERALD, { roughness: 0.78 }),
	);
	mtnMain.position.set(0, 0.17, 0);
	registerHit(mtnMain, "prop-cup");
	mtnGroup.add(mtnMain);

	const mtnSnow = new THREE.Mesh(
		trackRes(new THREE.ConeGeometry(0.11, 0.14, 6)),
		makeStdMat(PALETTE.WINDOW_WHITE, { roughness: 0.85 }),
	);
	mtnSnow.position.set(0, 0.27, 0);
	registerHit(mtnSnow, "prop-cup");
	mtnGroup.add(mtnSnow);

	const mtnSide = new THREE.Mesh(
		trackRes(new THREE.ConeGeometry(0.16, 0.22, 5)),
		makeStdMat(PALETTE.EMERALD, { roughness: 0.78 }),
	);
	mtnSide.position.set(-0.14, 0.11, 0.08);
	registerHit(mtnSide, "prop-cup");
	mtnGroup.add(mtnSide);
	cupGroup.add(mtnGroup);

	const glassMat = trackRes(
		new THREE.MeshPhysicalMaterial({
			color: PALETTE.EMERALD_LIGHT,
			transparent: true,
			opacity: 0.32,
			roughness: 0.1,
			metalness: 0.04,
			side: THREE.DoubleSide,
			depthWrite: false,
		}),
	);
	const glassWall = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.4, 0.4, 0.78, 32, 1, true)),
		glassMat,
	);
	glassWall.position.y = 0.47;
	glassWall.castShadow = false;
	registerHit(glassWall, "prop-cup");
	cupGroup.add(glassWall);

	const glassBottom = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.4, 0.4, 0.06, 32)),
		glassMat,
	);
	glassBottom.position.y = 0.09;
	glassBottom.castShadow = false;
	registerHit(glassBottom, "prop-cup");
	cupGroup.add(glassBottom);

	// ============================================================
	// CUP MIST SPRITES & PLAYING MUSIC NOTES
	// ============================================================
	const mistCanvas = document.createElement("canvas");
	mistCanvas.width = 128;
	mistCanvas.height = 128;
	const mistCtx = mistCanvas.getContext("2d");
	if (mistCtx) {
		const g = mistCtx.createRadialGradient(64, 64, 4, 64, 64, 60);
		g.addColorStop(0, "rgba(255, 255, 255, 0.85)");
		g.addColorStop(0.55, "rgba(168, 213, 191, 0.3)");
		g.addColorStop(1, "rgba(168, 213, 191, 0)");
		mistCtx.fillStyle = g;
		mistCtx.fillRect(0, 0, 128, 128);
	}
	const mistTex = trackRes(new THREE.CanvasTexture(mistCanvas));
	const cupMists: CupMist[] = [];
	for (let i = 0; i < 5; i++) {
		const smat = trackRes(
			new THREE.SpriteMaterial({
				map: mistTex,
				transparent: true,
				opacity: 0.28,
				depthWrite: false,
			}),
		);
		const sp = new THREE.Sprite(smat);
		const ang = (i / 5) * Math.PI * 2;
		const r = 0.26 + (i % 2) * 0.14;
		const bx = Math.cos(ang) * r;
		const bz = Math.sin(ang) * r;
		const by = 0.24 + (i % 3) * 0.18;
		sp.position.set(bx, by, bz);
		const sc = 0.45 + (i % 2) * 0.16;
		sp.scale.set(sc * 1.35, sc * 0.75, 1);
		sp.raycast = () => {};
		cupGroup.add(sp);
		cupMists.push({
			sprite: sp,
			baseX: bx,
			baseY: by,
			baseZ: bz,
			speed: 0.4 + (i % 3) * 0.1,
			phase: i * 0.9,
		});
	}

	const noteSymbols = ["♪", "♫", "✦"] as const;
	const noteTextures = noteSymbols.map((sym) => {
		const nc = document.createElement("canvas");
		nc.width = 128;
		nc.height = 128;
		const ctx = nc.getContext("2d");
		if (ctx) {
			ctx.font = "bold 76px sans-serif";
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			ctx.fillStyle = PALETTE.EMERALD;
			ctx.fillText(sym, 64, 68);
		}
		const t = trackRes(new THREE.CanvasTexture(nc));
		t.colorSpace = THREE.SRGBColorSpace;
		return t;
	});

	const notes: FloatingNote[] = [];
	let noteSpawnAccum = 0;

	const spawnNote = () => {
		if (notes.length >= 6) return;
		const tex = noteTextures[Math.floor(Math.random() * noteTextures.length)];
		const mat = new THREE.SpriteMaterial({
			map: tex,
			transparent: true,
			opacity: 1,
			depthWrite: false,
			toneMapped: false,
		});
		const sprite = new THREE.Sprite(mat);
		sprite.position.set(
			discX + (Math.random() - 0.5) * 0.7,
			0.45,
			discZ + (Math.random() - 0.5) * 0.6,
		);
		const baseScale = 0.22 + Math.random() * 0.06;
		sprite.scale.set(baseScale, baseScale, 1);
		sprite.raycast = () => {};
		playerGroup.add(sprite);
		notes.push({
			sprite,
			vx: (Math.random() - 0.5) * 0.14,
			vy: 0.5 + Math.random() * 0.18,
			age: 0,
			life: 1.8,
			phase: Math.random() * Math.PI * 2,
			baseScale,
		});
	};

	// ============================================================
	// RAYCASTING, KNOB DRAG & CLICK-BLANK-TO-EXIT
	// ============================================================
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
		} else if (!hit && currentPreset !== "overview") {
			handle.setPreset("overview");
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

	// ============================================================
	// DYNAMIC CANVAS TEXTURES: NOTEBOOK, MONITOR, CD LCD
	// ============================================================
	let notebookPage = 0;
	let notebookPageCount = 1;
	let lastNbKey = "";

	const drawNotebookIfDirty = (force = false) => {
		if (!nctx) return;
		const st = callbacks.getState();
		const pages = paginateLyrics(st.currentLyrics, 11);
		notebookPageCount = pages.length;
		if (notebookPage >= notebookPageCount) {
			notebookPage = 0;
		}
		const key = `${st.trackNo}|${st.playing}|${notebookPage}|${notebookPageCount}`;
		if (!force && key === lastNbKey) return;
		lastNbKey = key;
		callbacks.onNotebookPageChange?.(notebookPage, notebookPageCount);

		nctx.fillStyle = PALETTE.PAPER;
		nctx.fillRect(0, 0, 1024, 768);

		nctx.strokeStyle = "rgba(95, 163, 131, 0.16)";
		nctx.lineWidth = 1.5;
		for (let y = 136; y <= 670; y += 44) {
			nctx.beginPath();
			nctx.moveTo(56, y);
			nctx.lineTo(474, y);
			nctx.moveTo(550, y);
			nctx.lineTo(968, y);
			nctx.stroke();
		}

		const spineGrad = nctx.createLinearGradient(492, 0, 532, 0);
		spineGrad.addColorStop(0, "rgba(43, 54, 49, 0)");
		spineGrad.addColorStop(0.5, "rgba(43, 54, 49, 0.2)");
		spineGrad.addColorStop(1, "rgba(43, 54, 49, 0)");
		nctx.fillStyle = spineGrad;
		nctx.fillRect(492, 0, 40, 768);

		nctx.strokeStyle = "rgba(43, 54, 49, 0.35)";
		nctx.lineWidth = 2;
		nctx.beginPath();
		nctx.moveTo(512, 16);
		nctx.lineTo(512, 752);
		nctx.stroke();

		// Left page
		nctx.fillStyle = PALETTE.INK;
		nctx.font = 'bold 36px "Noto Serif SC", "Songti SC", serif';
		nctx.textBaseline = "top";
		nctx.textAlign = "left";
		nctx.fillText("观山杯 · 歌词本", 58, 52);

		nctx.fillStyle = "#3B785B";
		nctx.font = '20px "Noto Serif SC", "Songti SC", serif';
		nctx.fillText(`${st.albumTitle} · ${st.vocal} 演唱`, 58, 102);

		const listStartY = 176;
		const rowStep = 76;
		for (let i = 0; i < st.tracks.length; i++) {
			const trk = st.tracks[i];
			const ry = listStartY + i * rowStep;
			const isActive = trk.no === st.trackNo;

			if (isActive) {
				nctx.fillStyle = "rgba(95, 163, 131, 0.15)";
				nctx.fillRect(54, ry - 8, 418, 54);
				nctx.fillStyle = PALETTE.EMERALD;
				nctx.fillRect(54, ry + 42, 418, 3.5);
			}

			nctx.fillStyle = isActive ? "#2E5E48" : PALETTE.INK;
			nctx.font = isActive
				? 'bold 26px "Noto Serif SC", serif'
				: '24px "Noto Serif SC", serif';
			const prefix = isActive ? (st.playing ? "▶ " : "• ") : "";
			const noStr = trk.no.toString().padStart(2, "0");
			nctx.fillText(`${prefix}${noStr}  ${trk.title}`, 68, ry + 4);

			nctx.fillStyle = "rgba(43, 54, 49, 0.58)";
			nctx.font = '20px "JetBrains Mono", monospace';
			nctx.textAlign = "right";
			nctx.fillText(formatDuration(trk.duration), 460, ry + 8);
			nctx.textAlign = "left";
		}

		nctx.strokeStyle = "rgba(43, 54, 49, 0.4)";
		nctx.lineWidth = 2.5;
		nctx.beginPath();
		nctx.moveTo(64, 696);
		nctx.lineTo(132, 628);
		nctx.lineTo(186, 666);
		nctx.lineTo(256, 608);
		nctx.lineTo(318, 658);
		nctx.lineTo(382, 622);
		nctx.lineTo(458, 696);
		nctx.stroke();

		// Right page
		nctx.fillStyle = "#3B785B";
		nctx.font = 'bold 22px "JetBrains Mono", monospace';
		nctx.fillText(`TRACK ${st.trackNo.toString().padStart(2, "0")}`, 554, 52);

		nctx.fillStyle = PALETTE.INK;
		nctx.font = 'bold 34px "Noto Serif SC", "Songti SC", serif';
		nctx.fillText(st.trackTitle, 554, 82);

		const pageLines = pages[notebookPage] ?? [];
		nctx.font = '25px "Noto Serif SC", "Songti SC", serif';
		let ly = 154;
		for (const line of pageLines) {
			if (line.trim() !== "") {
				nctx.fillStyle = PALETTE.INK;
				nctx.fillText(line, 554, ly);
			}
			ly += 44;
		}

		nctx.fillStyle = "rgba(43, 54, 49, 0.65)";
		nctx.font = '20px "JetBrains Mono", monospace';
		nctx.textAlign = "right";
		nctx.fillText(`${notebookPage + 1} / ${notebookPageCount}`, 964, 706);
		nctx.textAlign = "left";

		nbTex.needsUpdate = true;
	};

	let lidOpen = false;
	let lidAngle = 0;
	let lidVelocity = 0;
	let discSpeed = 0;
	let volHudUntil = 0;
	let volHudValue = 0.7;
	let cupPulseUntil = 0;
	let paused = false;
	let disposed = false;
	let rafId = 0;
	let lastTime = performance.now();
	let elapsed = 0;
	let screenDrawTimer = 0;
	let freqBins: Uint8Array<ArrayBuffer> | null = null;
	let smoothedPeaks = new Float32Array(28);

	const drawLcd = (now: number, rms: number) => {
		if (!lctx) return;
		const st = callbacks.getState();

		lctx.fillStyle = PALETTE.LCD_BG;
		lctx.fillRect(0, 0, 512, 128);

		lctx.fillStyle = "rgba(159, 242, 200, 0.04)";
		for (let y = 0; y < 128; y += 4) {
			lctx.fillRect(0, y, 512, 1);
		}

		lctx.fillStyle = PALETTE.LCD_TEXT;
		lctx.font = 'bold 26px "JetBrains Mono", ui-monospace, monospace';
		lctx.textBaseline = "top";
		if (now < volHudUntil) {
			const lvl = Math.round(volHudValue * 10)
				.toString()
				.padStart(2, "0");
			lctx.fillText(`VOL ${lvl}`, 18, 12);
			lctx.fillStyle = "rgba(159, 242, 200, 0.25)";
			lctx.fillRect(160, 20, 320, 12);
			lctx.fillStyle = PALETTE.LCD_TEXT;
			lctx.fillRect(160, 20, 320 * volHudValue, 12);
		} else {
			const trk = st.trackNo.toString().padStart(2, "0");
			const tm = formatDuration(st.time);
			const icon = st.playing ? "▶" : "❚❚";
			lctx.fillText(`${icon} TRK ${trk}  ${tm}`, 18, 12);
			lctx.font = 'bold 20px "JetBrains Mono", ui-monospace, monospace';
			lctx.fillStyle =
				st.loop === "one" ? PALETTE.EMERALD_LIGHT : "rgba(159, 242, 200, 0.65)";
			lctx.fillText(st.loop === "one" ? "RPT1" : "ALL", 438, 15);
		}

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

		const baseLine = 122;
		const maxH = 38 + rms * 8;
		lctx.beginPath();
		lctx.moveTo(16, baseLine);
		for (let i = 0; i < smoothedPeaks.length; i++) {
			const x = 16 + (i / (smoothedPeaks.length - 1)) * 480;
			const env = 0.35 + 0.65 * Math.sin((i / (smoothedPeaks.length - 1)) * Math.PI);
			const h = 4 + smoothedPeaks[i] * maxH * env;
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

	const drawMonitor = (rms: number) => {
		if (!monCtx) return;
		const st = callbacks.getState();

		monCtx.fillStyle = PALETTE.LCD_BG;
		monCtx.fillRect(0, 0, 960, 560);

		monCtx.fillStyle = "rgba(159, 242, 200, 0.03)";
		for (let y = 0; y < 560; y += 5) {
			monCtx.fillRect(0, y, 960, 1);
		}

		monCtx.fillStyle = PALETTE.LCD_TEXT;
		monCtx.font = 'bold 30px "JetBrains Mono", monospace';
		monCtx.textBaseline = "top";
		monCtx.textAlign = "left";
		const trkStr = `TRK ${st.trackNo.toString().padStart(2, "0")}  ${formatDuration(st.time)}`;
		monCtx.fillText(trkStr, 42, 32);

		monCtx.textAlign = "right";
		monCtx.fillStyle = st.playing ? PALETTE.LCD_TEXT : PALETTE.EMERALD_LIGHT;
		monCtx.fillText(
			`${st.playing ? "PLAYING" : "PAUSED"} · ${st.loop === "one" ? "RPT1" : "ALL"}`,
			918,
			32,
		);

		monCtx.strokeStyle = "rgba(95, 163, 131, 0.45)";
		monCtx.lineWidth = 2;
		monCtx.beginPath();
		monCtx.moveTo(42, 82);
		monCtx.lineTo(918, 82);
		monCtx.stroke();

		monCtx.textAlign = "center";
		monCtx.fillStyle = PALETTE.EMERALD_LIGHT;
		monCtx.font = '30px "Noto Serif SC", serif';
		monCtx.fillText(`${st.trackTitle} · ${st.vocal}`, 480, 122);

		monCtx.fillStyle = PALETTE.BODY_FOG;
		monCtx.font = 'bold 44px "Noto Serif SC", serif';
		const lyric = st.activeLyricLine || st.albumTitle;
		if (lyric.length <= 15) {
			monCtx.fillText(lyric, 480, 206);
		} else {
			const mid = Math.ceil(lyric.length / 2);
			monCtx.fillText(lyric.slice(0, mid), 480, 182);
			monCtx.fillText(lyric.slice(mid), 480, 240);
		}

		const baseY = 486;
		const maxH = 145 + rms * 34;
		monCtx.beginPath();
		monCtx.moveTo(42, baseY);
		for (let i = 0; i < smoothedPeaks.length; i++) {
			const x = 42 + (i / (smoothedPeaks.length - 1)) * 876;
			const env =
				0.32 + 0.68 * Math.sin((i / (smoothedPeaks.length - 1)) * Math.PI);
			const h = 12 + smoothedPeaks[i] * maxH * env;
			monCtx.lineTo(x, baseY - h);
		}
		monCtx.lineTo(918, baseY);
		monCtx.closePath();
		monCtx.fillStyle = "rgba(95, 163, 131, 0.45)";
		monCtx.fill();
		monCtx.strokeStyle = PALETTE.LCD_TEXT;
		monCtx.lineWidth = 3;
		monCtx.stroke();

		const ratio =
			st.duration > 0 ? Math.min(1, Math.max(0, st.time / st.duration)) : 0;
		monCtx.fillStyle = "rgba(159, 242, 200, 0.2)";
		monCtx.fillRect(42, 512, 876, 10);
		monCtx.fillStyle = PALETTE.EMERALD;
		monCtx.fillRect(42, 512, 876 * ratio, 10);

		monCtx.textAlign = "left";
		monTex.needsUpdate = true;
	};

	const updateSmoothedSpectrum = (
		analyser: AnalyserNode | null,
		playing: boolean,
	): number => {
		const count = smoothedPeaks.length;
		if (analyser && playing) {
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
			for (let i = 0; i < count; i++) {
				const binIdx = Math.min(
					freqBins.length - 1,
					Math.floor((i / count) * (freqBins.length * 0.7)),
				);
				const val = freqBins[binIdx] / 255;
				smoothedPeaks[i] = smoothedPeaks[i] * 0.65 + val * 0.35;
			}
			return Math.sqrt(sum / Math.max(1, len));
		}
		for (let i = 0; i < count; i++) {
			const baseRidge =
				Math.sin((i / count) * Math.PI) * 0.22 +
				Math.sin((i / count) * Math.PI * 3) * 0.08;
			smoothedPeaks[i] =
				smoothedPeaks[i] * 0.85 + Math.max(0.05, baseRidge) * 0.15;
		}
		return 0;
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
		const rms = updateSmoothedSpectrum(st.analyser, st.playing);

		// Disc spin
		const targetSpeed = st.playing ? (reducedMotion ? 0.8 : 2.2) : 0;
		discSpeed += (targetSpeed - discSpeed) * Math.min(1, dt * 4.5);
		discGroup.rotation.y -= discSpeed * dt;

		// Lid spring animation (-92 deg open -> never hits frame/monitor)
		const targetLid = lidOpen ? (-92 * Math.PI) / 180 : 0;
		const force = (targetLid - lidAngle) * 140 - lidVelocity * 16;
		lidVelocity += force * dt;
		lidAngle += lidVelocity * dt;
		lidPivot.rotation.x = lidAngle;

		// Button press & hover feedback
		for (const btn of buttonAnims.values()) {
			if (btn.press > 0) {
				btn.press = Math.max(0, btn.press - dt * 5.2);
			}
			const p = Math.sin(btn.press * Math.PI);
			const targetY = btn.baseY + (btn.hover ? 0.012 : 0) - p * 0.025;
			btn.mesh.position.y +=
				(targetY - btn.mesh.position.y) * Math.min(1, dt * 18);
			const sy = 1 - p * 0.08;
			btn.mesh.scale.set(1, sy, 1);
		}

		knobGroup.rotation.z = -(st.volume - 0.5) * 2.4;

		// Cup mist & pulse
		const cupGlowActive = now < cupPulseUntil;
		glassMat.opacity = cupGlowActive ? 0.5 : 0.32;
		for (const m of cupMists) {
			m.sprite.material.opacity = cupGlowActive ? 0.42 : 0.28;
			if (!reducedMotion) {
				m.sprite.position.x =
					m.baseX + Math.sin(elapsed * m.speed + m.phase) * 0.08;
				m.sprite.position.z =
					m.baseZ + Math.cos(elapsed * m.speed * 0.8 + m.phase) * 0.07;
				m.sprite.position.y =
					m.baseY + Math.sin(elapsed * 0.9 + m.phase) * 0.03;
			}
		}

		// Playing music notes
		if (st.playing && !reducedMotion) {
			noteSpawnAccum += dt;
			if (noteSpawnAccum >= 0.65) {
				noteSpawnAccum = 0;
				spawnNote();
			}
		}
		for (let i = notes.length - 1; i >= 0; i--) {
			const n = notes[i];
			n.age += dt;
			if (n.age >= n.life) {
				playerGroup.remove(n.sprite);
				n.sprite.material.dispose();
				notes.splice(i, 1);
				continue;
			}
			n.sprite.position.y += n.vy * dt;
			n.sprite.position.x +=
				(n.vx + Math.sin(n.age * 4 + n.phase) * 0.12) * dt;
			const fade = 1 - Math.pow(n.age / n.life, 1.8);
			n.sprite.material.opacity = fade;
			const pulse = n.baseScale * (1 + rms * 0.28);
			n.sprite.scale.set(pulse, pulse, 1);
		}

		// Smooth camera preset transition
		if (transitionActive) {
			const alpha = 1 - Math.exp(-5.2 * dt);
			camera.position.lerp(targetCamPos, alpha);
			controls.target.lerp(targetCamLook, alpha);
			if (
				camera.position.distanceTo(targetCamPos) < 0.02 &&
				controls.target.distanceTo(targetCamLook) < 0.02
			) {
				camera.position.copy(targetCamPos);
				controls.target.copy(targetCamLook);
				transitionActive = false;
			}
		} else if (
			currentPreset === "overview" &&
			!isUserOrbiting &&
			now - lastControlInteraction > 4000
		) {
			const pose = getPresetPose("overview");
			targetCamPos.set(...pose.pos);
			targetCamLook.set(...pose.target);
			camera.position.lerp(targetCamPos, Math.min(1, dt * 1.4));
			controls.target.lerp(targetCamLook, Math.min(1, dt * 1.4));
		}
		controls.update();

		drawNotebookIfDirty(false);
		screenDrawTimer += dt;
		if (screenDrawTimer >= 0.05) {
			screenDrawTimer = 0;
			drawLcd(now, rms);
			drawMonitor(rms);
		}

		renderer.render(scene, camera);
	};

	drawNotebookIfDirty(true);
	drawLcd(performance.now(), 0);
	drawMonitor(0);
	rafId = requestAnimationFrame(animate);

	const handle: DeskSceneHandle = {
		setPreset(preset: CameraPreset) {
			currentPreset = preset;
			camera.fov = computeFov(preset);
			camera.updateProjectionMatrix();
			const pose = getPresetPose(preset);
			targetCamPos.set(...pose.pos);
			targetCamLook.set(...pose.target);
			transitionActive = true;
			lastControlInteraction = performance.now();
			callbacks.onPresetChange?.(preset);
		},
		getPreset() {
			return currentPreset;
		},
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
		setNotebookPage(page: number) {
			const clamped = Math.max(0, Math.min(notebookPageCount - 1, page));
			if (clamped !== notebookPage) {
				notebookPage = clamped;
				drawNotebookIfDirty(true);
			}
		},
		getNotebookPageCount() {
			return notebookPageCount;
		},
		triggerCupPulse() {
			cupPulseUntil = performance.now() + 900;
		},
		resize() {
			if (disposed) return;
			const w = Math.max(container.clientWidth, 1);
			const h = Math.max(container.clientHeight, 1);
			camera.fov = computeFov(currentPreset);
			camera.aspect = w / h;
			camera.updateProjectionMatrix();
			renderer.setSize(w, h);
			if (!isUserOrbiting) {
				const pose = getPresetPose(currentPreset);
				targetCamPos.set(...pose.pos);
				targetCamLook.set(...pose.target);
				transitionActive = true;
			}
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
				playerGroup.remove(n.sprite);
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
