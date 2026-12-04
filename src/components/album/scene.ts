import type * as THREE_NS from "three";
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
	SILVER_METAL: "#DCE3DF",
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
	LEAF_DARK: "#55876A",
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
	| "prop-cd"
	| "prop-frame"
	| "prop-notebook"
	| "prop-monitor"
	| "prop-cup";

export interface HoverInfo {
	target: HitTarget;
	label: string;
	x: number;
	y: number;
}

export interface HitUv {
	x: number;
	y: number;
}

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
	onHit: (target: HitTarget, uv?: HitUv) => void;
	onVolumeDrag: (delta: number) => void;
	onPresetChange?: (preset: CameraPreset) => void;
	onHoverChange?: (info: HoverInfo | null) => void;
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
	const [THREE, { RoundedBoxGeometry }, { RoomEnvironment }] =
		await Promise.all([
			import("three"),
			import("three/examples/jsm/geometries/RoundedBoxGeometry.js"),
			import("three/examples/jsm/environments/RoomEnvironment.js"),
		]);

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
	renderer.domElement.style.touchAction = "pan-y";
	container.appendChild(renderer.domElement);

	const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

	const scene = new THREE.Scene();
	scene.fog = new THREE.FogExp2(0xedf3f0, 0.008);

	// Procedural studio environment map for crisp glass, wood & metallic sheen
	const pmremGenerator = new THREE.PMREMGenerator(renderer);
	const roomEnv = new RoomEnvironment();
	const envRT = trackRes(pmremGenerator.fromScene(roomEnv, 0.04));
	roomEnv.dispose();
	pmremGenerator.dispose();
	scene.environment = envRT.texture;
	scene.environmentIntensity = 0.55;

	// Camera presets (ergonomic 5-object layout, cup at right desk edge)
	const PRESETS_DESKTOP: Record<
		CameraPreset,
		{ pos: [number, number, number]; target: [number, number, number] }
	> = {
		overview: { pos: [0.0, 4.2, 11.4], target: [0.0, 1.1, -0.35] },
		cd: { pos: [-2.3, 2.3, 4.65], target: [-3.35, 0.35, 1.35] },
		frame: { pos: [-3.05, 1.45, 2.45], target: [-4.5, 1.05, -1.65] },
		notebook: { pos: [0.8, 4.05, 3.85], target: [1.05, 0.08, 1.25] },
		monitor: { pos: [0.0, 2.25, 3.35], target: [0.0, 2.25, -2.2] },
	};

	const PRESETS_MOBILE: Record<
		CameraPreset,
		{ pos: [number, number, number]; target: [number, number, number] }
	> = {
		overview: { pos: [0.0, 6.4, 17.6], target: [-0.1, 1.05, -0.2] },
		cd: { pos: [-2.1, 2.7, 5.4], target: [-3.35, 0.35, 1.35] },
		frame: { pos: [-2.55, 1.6, 3.45], target: [-4.5, 1.05, -1.65] },
		notebook: { pos: [0.85, 4.65, 4.45], target: [1.05, 0.08, 1.25] },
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
				(2 * Math.atan(0.36 / Math.max(aspect, 0.36)) * 180) / Math.PI;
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

	// Cinematic intro push-in from further back
	const overviewPose = getPresetPose("overview");
	const introStartPos = reducedMotion
		? new THREE.Vector3(...overviewPose.pos)
		: new THREE.Vector3(
				overviewPose.pos[0],
				overviewPose.pos[1] + 1.3,
				overviewPose.pos[2] + 2.8,
			);
	camera.position.copy(introStartPos);
	const currentLookAt = new THREE.Vector3(...overviewPose.target);
	camera.lookAt(currentLookAt);

	let introActive = !reducedMotion;
	let introElapsed = 0;
	const introDuration = 1.6;
	let transitionActive = false;
	const targetCamPos = new THREE.Vector3(...overviewPose.pos);
	const targetCamLook = new THREE.Vector3(...overviewPose.target);

	// Subtle pointer parallax
	let pointerNormX = 0;
	let pointerNormY = 0;
	let smoothParallaxX = 0;
	let smoothParallaxY = 0;

	// Window key light + sky hemisphere + soft window rim fill
	const keyLight = new THREE.DirectionalLight(0xfff8ec, 1.95);
	keyLight.position.set(-5.2, 8.6, 5.2);
	keyLight.castShadow = true;
	keyLight.shadow.mapSize.set(2048, 2048);
	keyLight.shadow.camera.left = -9;
	keyLight.shadow.camera.right = 9;
	keyLight.shadow.camera.top = 7;
	keyLight.shadow.camera.bottom = -7;
	keyLight.shadow.camera.near = 1;
	keyLight.shadow.camera.far = 26;
	keyLight.shadow.radius = 3.5;
	keyLight.shadow.bias = -0.0005;
	keyLight.shadow.normalBias = 0.02;
	scene.add(keyLight);

	const hemiLight = new THREE.HemisphereLight(0xf8fcff, 0xe6ded2, 0.95);
	scene.add(hemiLight);

	const rimLight = new THREE.DirectionalLight(0xe8f4ff, 0.55);
	rimLight.position.set(0, 4.6, -5.2);
	scene.add(rimLight);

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

	// Shared soft elliptical Contact AO helper
	const aoCanvas = document.createElement("canvas");
	aoCanvas.width = 256;
	aoCanvas.height = 256;
	const aoCtx = aoCanvas.getContext("2d");
	if (aoCtx) {
		const grad = aoCtx.createRadialGradient(128, 128, 24, 128, 128, 124);
		grad.addColorStop(0, "rgba(32, 42, 37, 0.85)");
		grad.addColorStop(0.55, "rgba(32, 42, 37, 0.35)");
		grad.addColorStop(1, "rgba(32, 42, 37, 0)");
		aoCtx.fillStyle = grad;
		aoCtx.fillRect(0, 0, 256, 256);
	}
	const aoTex = trackRes(new THREE.CanvasTexture(aoCanvas));

	const createContactAo = (
		w: number,
		d: number,
		opacity = 0.24,
	): THREE_NS.Mesh => {
		const m = new THREE.Mesh(
			trackRes(new THREE.PlaneGeometry(w, d)),
			trackRes(
				new THREE.MeshBasicMaterial({
					map: aoTex,
					transparent: true,
					opacity,
					depthWrite: false,
				}),
			),
		);
		m.rotation.x = -Math.PI / 2;
		m.raycast = () => {};
		return m;
	};

	// Walnut wood texture for CD player control bar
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

	// Light oak grain texture for picture frame & cup coaster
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
	// WHITE BEDROOM WALL, CLEAN WINDOWSILL, WINDOW & SKY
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

	const sillMesh = setShadowFlags(
		new THREE.Mesh(
			trackRes(new THREE.BoxGeometry(13.4, 0.18, 0.9)),
			makeStdMat(PALETTE.WINDOW_WHITE, { roughness: 0.8 }),
		),
	);
	sillMesh.position.set(0, 1.01, -4.15);
	scene.add(sillMesh);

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

	// Refined windowsill ceramic pot (LatheGeometry) + 7 curved broad leaves
	const sillPlant = new THREE.Group();
	sillPlant.position.set(-4.9, 1.1, -4.1);
	const potPoints = [
		new THREE.Vector2(0.0, 0.0),
		new THREE.Vector2(0.24, 0.0),
		new THREE.Vector2(0.32, 0.18),
		new THREE.Vector2(0.34, 0.38),
		new THREE.Vector2(0.3, 0.45),
		new THREE.Vector2(0.26, 0.45),
	];
	const potMesh = setShadowFlags(
		new THREE.Mesh(
			trackRes(new THREE.LatheGeometry(potPoints, 24)),
			makeStdMat(PALETTE.POT_CREAM, { roughness: 0.85 }),
		),
	);
	sillPlant.add(potMesh);

	const soilDisc = new THREE.Mesh(
		trackRes(new THREE.CircleGeometry(0.27, 20)),
		makeStdMat("#4B3F35", { roughness: 0.95 }),
	);
	soilDisc.rotation.x = -Math.PI / 2;
	soilDisc.position.y = 0.41;
	sillPlant.add(soilDisc);

	const leafGeo = trackRes(new THREE.SphereGeometry(0.2, 12, 10));
	leafGeo.scale(0.65, 1.45, 0.14);
	const leafMatMain = makeStdMat(PALETTE.LEAF, { roughness: 0.78 });
	const leafMatDark = makeStdMat(PALETTE.LEAF_DARK, { roughness: 0.8 });
	const broadLeaves: {
		x: number;
		y: number;
		z: number;
		rx: number;
		ry: number;
		rz: number;
		s: number;
		dark: boolean;
	}[] = [
		{ x: 0.0, y: 0.66, z: 0.0, rx: 0.18, ry: 0.2, rz: 0.05, s: 1.05, dark: false },
		{ x: -0.14, y: 0.58, z: 0.1, rx: 0.48, ry: -0.5, rz: 0.48, s: 0.95, dark: true },
		{ x: 0.15, y: 0.6, z: 0.08, rx: 0.44, ry: 0.6, rz: -0.46, s: 0.92, dark: false },
		{ x: -0.12, y: 0.62, z: -0.1, rx: -0.42, ry: 0.4, rz: 0.42, s: 0.88, dark: false },
		{ x: 0.13, y: 0.57, z: -0.11, rx: -0.46, ry: -0.5, rz: -0.4, s: 0.85, dark: true },
		{ x: 0.02, y: 0.54, z: 0.16, rx: 0.65, ry: 0.0, rz: -0.1, s: 0.82, dark: true },
		{ x: -0.04, y: 0.72, z: -0.04, rx: -0.22, ry: 0.8, rz: 0.18, s: 0.84, dark: false },
	];
	for (const lf of broadLeaves) {
		const m = setShadowFlags(
			new THREE.Mesh(leafGeo, lf.dark ? leafMatDark : leafMatMain),
		);
		m.position.set(lf.x, lf.y, lf.z);
		m.rotation.set(lf.rx, lf.ry, lf.rz);
		m.scale.setScalar(lf.s);
		sillPlant.add(m);
	}
	scene.add(sillPlant);

	// Spacious white desk (20 x 0.3 x 9) + thin pale-oak front trim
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

	// Soft window-pane sunlight patch on desk surface (y = 0.003)
	const sunCanvas = document.createElement("canvas");
	sunCanvas.width = 512;
	sunCanvas.height = 512;
	const sunCtx = sunCanvas.getContext("2d");
	if (sunCtx) {
		sunCtx.clearRect(0, 0, 512, 512);
		sunCtx.filter = "blur(26px)";
		sunCtx.fillStyle = "#FFFDF5";
		sunCtx.fillRect(58, 70, 175, 360);
		sunCtx.fillRect(278, 70, 175, 360);
	}
	const sunTex = trackRes(new THREE.CanvasTexture(sunCanvas));
	sunTex.colorSpace = THREE.SRGBColorSpace;
	const sunPatch = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(11.5, 6.2)),
		trackRes(
			new THREE.MeshBasicMaterial({
				map: sunTex,
				transparent: true,
				opacity: 0.18,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
				toneMapped: false,
			}),
		),
	);
	sunPatch.rotation.x = -Math.PI / 2;
	sunPatch.rotation.z = -0.22;
	sunPatch.position.set(0.5, 0.003, 0.4);
	sunPatch.raycast = () => {};
	scene.add(sunPatch);

	// ============================================================
	// PROP 1: 24" MINIMALIST WHITE MONITOR (x = 0, z = -2.2)
	// ============================================================
	const monitorGroup = new THREE.Group();
	monitorGroup.position.set(0.0, 0, -2.2);
	scene.add(monitorGroup);

	const monAo = createContactAo(2.2, 1.5, 0.24);
	monAo.position.set(0, 0.002, 0);
	monitorGroup.add(monAo);

	const monBase = setShadowFlags(
		new THREE.Mesh(
			trackRes(new THREE.BoxGeometry(1.6, 0.05, 1.05)),
			makeStdMat(PALETTE.BODY_FOG, { roughness: 0.76 }),
		),
	);
	monBase.position.set(0, 0.025, 0);
	registerHit(monBase, "prop-monitor");
	monitorGroup.add(monBase);

	const monNeck = setShadowFlags(
		new THREE.Mesh(
			trackRes(new THREE.BoxGeometry(0.24, 1.1, 0.14)),
			makeStdMat(PALETTE.BODY_FOG, { roughness: 0.76 }),
		),
	);
	monNeck.position.set(0, 0.6, -0.18);
	registerHit(monNeck, "prop-monitor");
	monitorGroup.add(monNeck);

	const monCasing = setShadowFlags(
		new THREE.Mesh(
			trackRes(new RoundedBoxGeometry(4.8, 2.85, 0.14, 3, 0.05)),
			makeStdMat(PALETTE.WINDOW_WHITE, { roughness: 0.74 }),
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
	// PROP 2: LIGHT-OAK COVER FRAME (x = -4.5, z = -1.65)
	// ============================================================
	const frameRoot = new THREE.Group();
	frameRoot.position.set(-4.5, 0, -1.65);
	frameRoot.rotation.y = 0.24;
	scene.add(frameRoot);

	const frameAo = createContactAo(2.5, 1.1, 0.22);
	frameAo.position.set(0, 0.002, -0.12);
	frameRoot.add(frameAo);

	const frameTilt = new THREE.Group();
	frameTilt.position.set(0, 1.04, 0);
	frameTilt.rotation.x = -0.14;
	frameRoot.add(frameTilt);

	const frameOuter = setShadowFlags(
		new THREE.Mesh(
			trackRes(new RoundedBoxGeometry(2.1, 2.1, 0.12, 3, 0.04)),
			makeStdMat(PALETTE.OAK_LIGHT, { map: oakTex, roughness: 0.8 }),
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
	// PROP 3: WOODEN CD PLAYER (x = -3.35, z = 1.35)
	// ============================================================
	const playerGroup = new THREE.Group();
	const playerBaseY = 0.295;
	playerGroup.position.set(-3.35, playerBaseY, 1.35);
	playerGroup.rotation.y = 0.12;
	scene.add(playerGroup);

	const cdAo = createContactAo(2.95, 2.35, 0.24);
	cdAo.position.set(0, -playerBaseY + 0.002, 0);
	playerGroup.add(cdAo);

	const bodyOffsetX = -0.25;
	const woodOffsetX = 1.025;
	const discX = -0.25;
	const discZ = 0.0;

	const bodyMesh = setShadowFlags(
		new THREE.Mesh(
			trackRes(new RoundedBoxGeometry(2.05, 0.48, 1.95, 4, 0.1)),
			makeStdMat(PALETTE.BODY_FOG, { roughness: 0.78 }),
		),
	);
	bodyMesh.position.set(bodyOffsetX, 0, 0);
	registerHit(bodyMesh, "prop-cd");
	playerGroup.add(bodyMesh);

	// 4 feet resting at y = 0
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
		makeStdMat(PALETTE.BODY_FOG, { roughness: 0.6 }),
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

	// Brushed silver metal ring + emerald spindle hub
	const silverRing = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.125, 0.125, 0.028, 28)),
		makeStdMat(PALETTE.SILVER_METAL, { roughness: 0.24, metalness: 0.78 }),
	);
	silverRing.position.y = 0.014;
	registerHit(silverRing, "disc");
	discGroup.add(silverRing);

	const hubMesh = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.098, 0.106, 0.045, 24)),
		makeStdMat(PALETTE.EMERALD, { roughness: 0.55 }),
	);
	hubMesh.position.y = 0.017;
	registerHit(hubMesh, "disc");
	discGroup.add(hubMesh);

	const spindleMesh = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.035, 0.035, 0.055, 16)),
		makeStdMat(PALETTE.TRAY_DARK, { roughness: 0.8 }),
	);
	spindleMesh.position.y = 0.019;
	discGroup.add(spindleMesh);

	// Walnut wood bar
	const woodMesh = setShadowFlags(
		new THREE.Mesh(
			trackRes(new RoundedBoxGeometry(0.5, 0.56, 1.95, 4, 0.08)),
			makeStdMat(PALETTE.WOOD_BASE, { map: woodTex, roughness: 0.75 }),
		),
	);
	woodMesh.position.set(woodOffsetX, 0.04, 0);
	registerHit(woodMesh, "prop-cd");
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
				makeStdMat(spec.color, { roughness: 0.72 }),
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
			makeStdMat(PALETTE.CREAM_BTN, { roughness: 0.75 }),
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

	// Front LCD with recessed trim
	const lcdCanvas = document.createElement("canvas");
	lcdCanvas.width = 512;
	lcdCanvas.height = 128;
	const lctx = lcdCanvas.getContext("2d");
	const lcdTex = trackRes(new THREE.CanvasTexture(lcdCanvas));
	lcdTex.colorSpace = THREE.SRGBColorSpace;

	const lcdTrim = new THREE.Mesh(
		trackRes(new RoundedBoxGeometry(1.12, 0.33, 0.025, 2, 0.03)),
		makeStdMat("#DFE4DF", { roughness: 0.82 }),
	);
	lcdTrim.position.set(-0.56, 0.02, 0.962);
	playerGroup.add(lcdTrim);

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

	// Flush acrylic flip lid with glossy clearcoat + RoomEnvironment reflection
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
				opacity: 0.22,
				roughness: 0.06,
				metalness: 0.04,
				clearcoat: 1.0,
				clearcoatRoughness: 0.06,
				envMapIntensity: 1.4,
				depthWrite: false,
			}),
		),
	);
	lidMesh.position.set(0, 0.025, lidD / 2);
	lidMesh.castShadow = false;
	registerHit(lidMesh, "lid");
	lidPivot.add(lidMesh);

	const hingeGeo = trackRes(new THREE.BoxGeometry(0.16, 0.045, 0.08));
	const hingeMat = makeStdMat(PALETTE.TRAY_DARK, { roughness: 0.8 });
	for (const hx of [-0.8, 0.3]) {
		const hinge = setShadowFlags(new THREE.Mesh(hingeGeo, hingeMat));
		hinge.position.set(hx, 0.255, -0.955);
		playerGroup.add(hinge);
	}

	const stripMat = trackRes(
		new THREE.MeshBasicMaterial({
			color: 0xffffff,
			transparent: true,
			opacity: 0.34,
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
	// PROP 4: CURVED-PAGE B5 LYRICS NOTEBOOK (x = 1.05, z = 1.25)
	// ============================================================
	const notebookGroup = new THREE.Group();
	notebookGroup.position.set(1.05, 0, 1.25);
	notebookGroup.rotation.y = -0.08;
	scene.add(notebookGroup);

	const nbAo = createContactAo(4.0, 2.85, 0.22);
	nbAo.position.set(0, 0.002, 0);
	notebookGroup.add(nbAo);

	const nbCover = setShadowFlags(
		new THREE.Mesh(
			trackRes(new RoundedBoxGeometry(3.62, 0.05, 2.52, 3, 0.02)),
			makeStdMat(PALETTE.NOTEBOOK_COVER, { roughness: 0.88 }),
		),
	);
	nbCover.position.set(0, 0.025, 0);
	registerHit(nbCover, "prop-notebook");
	notebookGroup.add(nbCover);

	const nbPages = setShadowFlags(
		new THREE.Mesh(
			trackRes(new RoundedBoxGeometry(3.48, 0.036, 2.4, 3, 0.015)),
			makeStdMat(PALETTE.PAPER, { roughness: 0.92 }),
		),
	);
	nbPages.position.set(0, 0.06, 0);
	registerHit(nbPages, "prop-notebook");
	notebookGroup.add(nbPages);

	// Subdivided curved double-page surface (local +Z lifts upward after -PI/2 X rotation)
	const nbCanvas = document.createElement("canvas");
	nbCanvas.width = 1024;
	nbCanvas.height = 768;
	const nctx = nbCanvas.getContext("2d");
	const nbTex = trackRes(new THREE.CanvasTexture(nbCanvas));
	nbTex.colorSpace = THREE.SRGBColorSpace;
	nbTex.anisotropy = maxAniso;

	const curvedPageGeo = trackRes(new THREE.PlaneGeometry(3.46, 2.38, 36, 4));
	const posAttr = curvedPageGeo.getAttribute(
		"position",
	) as THREE_NS.BufferAttribute;
	for (let i = 0; i < posAttr.count; i++) {
		const px = posAttr.getX(i);
		const u = px / 3.46 + 0.5; // 0..1 across both pages
		const halfDist = Math.abs(u - 0.5) * 2; // 0 at spine, 1 at outer edge
		const arch = Math.sin(halfDist * Math.PI) * 0.072;
		posAttr.setZ(i, arch);
	}
	posAttr.needsUpdate = true;
	curvedPageGeo.computeVertexNormals();

	const nbSurface = new THREE.Mesh(
		curvedPageGeo,
		trackRes(new THREE.MeshBasicMaterial({ map: nbTex, toneMapped: false })),
	);
	nbSurface.rotation.x = -Math.PI / 2;
	nbSurface.position.set(0, 0.08, 0);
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

	// Minimalist pen resting neatly along top edge of notebook (zero right collision)
	const penGroup = new THREE.Group();
	penGroup.position.set(0.2, 0.048, -1.42);
	penGroup.rotation.y = Math.PI / 2 - 0.06;
	const penBody = setShadowFlags(
		new THREE.Mesh(
			trackRes(new THREE.CylinderGeometry(0.045, 0.045, 1.5, 12)),
			makeStdMat(PALETTE.WINDOW_WHITE, { roughness: 0.7 }),
		),
	);
	penBody.rotation.x = Math.PI / 2;
	penGroup.add(penBody);
	const penTip = setShadowFlags(
		new THREE.Mesh(
			trackRes(new THREE.ConeGeometry(0.045, 0.2, 12)),
			makeStdMat(PALETTE.EMERALD, { roughness: 0.65 }),
		),
	);
	penTip.rotation.x = Math.PI / 2;
	penTip.position.z = 0.85;
	penGroup.add(penTip);
	notebookGroup.add(penGroup);

	// ============================================================
	// PROP 5: GUANSHAN CUP (right-hand desk edge: x = 4.15, z = 1.55)
	// ============================================================
	const cupGroup = new THREE.Group();
	cupGroup.position.set(4.15, 0, 1.55);
	scene.add(cupGroup);

	const cupAo = createContactAo(1.22, 1.22, 0.24);
	cupAo.position.set(0, 0.002, 0);
	cupGroup.add(cupAo);

	const coaster = setShadowFlags(
		new THREE.Mesh(
			trackRes(new THREE.CylinderGeometry(0.52, 0.54, 0.06, 28)),
			makeStdMat(PALETTE.OAK_LIGHT, { map: oakTex, roughness: 0.8 }),
		),
	);
	coaster.position.y = 0.03;
	registerHit(coaster, "prop-cup");
	cupGroup.add(coaster);

	// Pale emerald water disc + 3 multi-peak snow-capped mountains inside cup
	const waterDisc = new THREE.Mesh(
		trackRes(new THREE.CircleGeometry(0.39, 32)),
		trackRes(
			new THREE.MeshPhysicalMaterial({
				color: "#BBE2CE",
				transparent: true,
				opacity: 0.55,
				roughness: 0.1,
				clearcoat: 0.8,
				depthWrite: false,
			}),
		),
	);
	waterDisc.rotation.x = -Math.PI / 2;
	waterDisc.position.y = 0.135;
	cupGroup.add(waterDisc);

	const mtnGroup = new THREE.Group();
	mtnGroup.position.set(0, 0.12, 0);
	const mountainPeaks = [
		{ x: 0.0, z: -0.02, r: 0.23, h: 0.38, snowR: 0.1, snowH: 0.15, snowY: 0.31, segs: 6 },
		{ x: -0.16, z: 0.09, r: 0.16, h: 0.26, snowR: 0.07, snowH: 0.1, snowY: 0.21, segs: 5 },
		{ x: 0.15, z: 0.1, r: 0.14, h: 0.22, snowR: 0.06, snowH: 0.09, snowY: 0.18, segs: 5 },
	];
	const mtnMat = makeStdMat(PALETTE.EMERALD, { roughness: 0.72 });
	const snowMat = makeStdMat(PALETTE.WINDOW_WHITE, { roughness: 0.82 });
	for (const pk of mountainPeaks) {
		const mtn = new THREE.Mesh(
			trackRes(new THREE.ConeGeometry(pk.r, pk.h, pk.segs)),
			mtnMat,
		);
		mtn.position.set(pk.x, pk.h / 2, pk.z);
		registerHit(mtn, "prop-cup");
		mtnGroup.add(mtn);

		const cap = new THREE.Mesh(
			trackRes(new THREE.ConeGeometry(pk.snowR, pk.snowH, pk.segs)),
			snowMat,
		);
		cap.position.set(pk.x, pk.snowY, pk.z);
		registerHit(cap, "prop-cup");
		mtnGroup.add(cap);
	}
	cupGroup.add(mtnGroup);

	const glassMat = trackRes(
		new THREE.MeshPhysicalMaterial({
			color: PALETTE.EMERALD_LIGHT,
			transparent: true,
			opacity: 0.28,
			roughness: 0.06,
			metalness: 0.02,
			clearcoat: 1.0,
			clearcoatRoughness: 0.05,
			envMapIntensity: 1.5,
			side: THREE.DoubleSide,
			depthWrite: false,
		}),
	);
	const glassWall = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.41, 0.41, 0.82, 36, 1, true)),
		glassMat,
	);
	glassWall.position.y = 0.51;
	glassWall.castShadow = false;
	registerHit(glassWall, "prop-cup");
	cupGroup.add(glassWall);

	const glassBottom = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.41, 0.41, 0.08, 36)),
		glassMat,
	);
	glassBottom.position.y = 0.1;
	glassBottom.castShadow = false;
	registerHit(glassBottom, "prop-cup");
	cupGroup.add(glassBottom);

	const glassRim = new THREE.Mesh(
		trackRes(new THREE.TorusGeometry(0.41, 0.014, 10, 40)),
		trackRes(
			new THREE.MeshPhysicalMaterial({
				color: "#D5EFE2",
				transparent: true,
				opacity: 0.65,
				roughness: 0.08,
				clearcoat: 1.0,
			}),
		),
	);
	glassRim.rotation.x = Math.PI / 2;
	glassRim.position.y = 0.92;
	cupGroup.add(glassRim);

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
	// RAYCASTING, HOVER TOOLTIPS, UV CLICKS & BLANK RETURN
	// ============================================================
	const getHoverLabel = (target: HitTarget): string => {
		switch (target) {
			case "btn-play":
				return callbacks.getState().playing ? "暂停播放" : "点击播放";
			case "btn-eject":
				return lidOpen ? "合上盖板" : "打开盖板";
			case "btn-prev":
				return "上一首";
			case "btn-next":
				return "下一首";
			case "btn-loop":
				return callbacks.getState().loop === "one"
					? "切换为列表循环"
					: "切换为单曲循环";
			case "knob":
				return "上下拖动调节音量";
			case "lid":
				return lidOpen ? "合上盖板" : "打开盖板";
			case "disc":
				return "光盘 · 点击播放 / 暂停";
			case "prop-cd":
				return currentPreset === "cd"
					? "CD 机 · 点击按键互动"
					: "CD 机 · 点击拉近操作";
			case "prop-frame":
				return currentPreset === "frame"
					? "封面相框 · 点击空白返回"
					: "封面相框 · 点击欣赏";
			case "prop-notebook":
				return currentPreset === "notebook"
					? "歌词本 · 点曲目切歌 / 点右下翻页"
					: "歌词本 · 点击翻阅";
			case "prop-monitor":
				return currentPreset === "monitor"
					? "显示屏 · 点击进度条跳转"
					: "显示屏 · 点击放大";
			case "prop-cup":
				return "观山杯 · 点击换下一首";
		}
	};

	const raycaster = new THREE.Raycaster();
	const pointerNdc = new THREE.Vector2();
	let draggingKnob = false;
	let dragStartY = 0;
	let downPos = { x: 0, y: 0 };
	let lastHoverTarget: HitTarget | null = null;

	const pickHit = (
		clientX: number,
		clientY: number,
	): { target: HitTarget; uv?: HitUv } | null => {
		const rect = renderer.domElement.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return null;
		pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
		pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
		raycaster.setFromCamera(pointerNdc, camera);
		const hits = raycaster.intersectObjects(interactiveMeshes, false);
		if (hits.length === 0) return null;
		const hit = hits[0];
		const target = hit.object.name as HitTarget;
		if (!target) return null;
		return {
			target,
			uv: hit.uv ? { x: hit.uv.x, y: hit.uv.y } : undefined,
		};
	};

	const onPointerMove = (e: PointerEvent) => {
		const rect = renderer.domElement.getBoundingClientRect();
		if (rect.width > 0 && rect.height > 0) {
			pointerNormX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
			pointerNormY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
		}

		if (draggingKnob) {
			const dy = dragStartY - e.clientY;
			dragStartY = e.clientY;
			callbacks.onVolumeDrag(dy / 140);
			return;
		}

		const picked = pickHit(e.clientX, e.clientY);
		const target = picked?.target ?? null;
		renderer.domElement.style.cursor = target
			? target === "knob"
				? "ns-resize"
				: "pointer"
			: "default";

		for (const [k, b] of buttonAnims) {
			b.hover = target === k;
		}

		if (target) {
			lastHoverTarget = target;
			callbacks.onHoverChange?.({
				target,
				label: getHoverLabel(target),
				x: e.clientX,
				y: e.clientY,
			});
		} else if (lastHoverTarget !== null) {
			lastHoverTarget = null;
			callbacks.onHoverChange?.(null);
		}
	};

	const onPointerDown = (e: PointerEvent) => {
		downPos = { x: e.clientX, y: e.clientY };
		const picked = pickHit(e.clientX, e.clientY);
		if (picked?.target === "knob") {
			draggingKnob = true;
			dragStartY = e.clientY;
			renderer.domElement.setPointerCapture(e.pointerId);
		}
	};

	const onPointerUp = (e: PointerEvent) => {
		if (draggingKnob) {
			draggingKnob = false;
			try {
				renderer.domElement.releasePointerCapture(e.pointerId);
			} catch {
				// ignore
			}
			return;
		}
		const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
		if (dist > 8) return;
		const picked = pickHit(e.clientX, e.clientY);
		if (picked) {
			callbacks.onHit(picked.target, picked.uv);
		} else if (currentPreset !== "overview") {
			handle.setPreset("overview");
		}
	};

	const onPointerLeave = () => {
		for (const b of buttonAnims.values()) {
			b.hover = false;
		}
		if (lastHoverTarget !== null) {
			lastHoverTarget = null;
			callbacks.onHoverChange?.(null);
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
		spineGrad.addColorStop(0.5, "rgba(43, 54, 49, 0.24)");
		spineGrad.addColorStop(1, "rgba(43, 54, 49, 0)");
		nctx.fillStyle = spineGrad;
		nctx.fillRect(492, 0, 40, 768);

		nctx.strokeStyle = "rgba(43, 54, 49, 0.35)";
		nctx.lineWidth = 2;
		nctx.beginPath();
		nctx.moveTo(512, 16);
		nctx.lineTo(512, 752);
		nctx.stroke();

		// Left page: header + interactive 5-track index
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

		// Right page: active track lyrics + page indicator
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
		nctx.fillText(`${notebookPage + 1} / ${notebookPageCount} ▸`, 964, 706);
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
		monCtx.fillRect(42, 512, 876, 12);
		monCtx.fillStyle = PALETTE.EMERALD;
		monCtx.fillRect(42, 512, 876 * ratio, 12);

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

		// Lid spring animation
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
		glassMat.opacity = cupGlowActive ? 0.45 : 0.28;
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

		// Smooth pointer parallax + cinematic camera motion
		if (!reducedMotion) {
			smoothParallaxX += (pointerNormX - smoothParallaxX) * Math.min(1, dt * 4);
			smoothParallaxY += (pointerNormY - smoothParallaxY) * Math.min(1, dt * 4);
		}
		const pxScale = currentPreset === "overview" ? 0.42 : 0.08;
		const pyScale = currentPreset === "overview" ? 0.18 : 0.05;
		const parX = reducedMotion ? 0 : smoothParallaxX * pxScale;
		const parY = reducedMotion ? 0 : -smoothParallaxY * pyScale;

		if (introActive) {
			introElapsed += dt;
			const t = Math.min(1, introElapsed / introDuration);
			const ease = 1 - Math.pow(1 - t, 3);
			const pose = getPresetPose("overview");
			camera.position.set(
				THREE.MathUtils.lerp(introStartPos.x, pose.pos[0] + parX, ease),
				THREE.MathUtils.lerp(introStartPos.y, pose.pos[1] + parY, ease),
				THREE.MathUtils.lerp(introStartPos.z, pose.pos[2], ease),
			);
			currentLookAt.set(...pose.target);
			if (t >= 1) {
				introActive = false;
			}
		} else {
			const pose = getPresetPose(currentPreset);
			targetCamPos.set(pose.pos[0] + parX, pose.pos[1] + parY, pose.pos[2]);
			targetCamLook.set(...pose.target);
			const alpha = transitionActive
				? 1 - Math.exp(-5.4 * dt)
				: 1 - Math.exp(-6.0 * dt);
			camera.position.lerp(targetCamPos, alpha);
			currentLookAt.lerp(targetCamLook, alpha);
			if (
				transitionActive &&
				camera.position.distanceTo(targetCamPos) < 0.03
			) {
				transitionActive = false;
			}
		}
		camera.lookAt(currentLookAt);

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
			introActive = false;
			currentPreset = preset;
			camera.fov = computeFov(preset);
			camera.updateProjectionMatrix();
			const pose = getPresetPose(preset);
			targetCamPos.set(...pose.pos);
			targetCamLook.set(...pose.target);
			transitionActive = true;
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
			const pose = getPresetPose(currentPreset);
			targetCamPos.set(...pose.pos);
			targetCamLook.set(...pose.target);
			transitionActive = true;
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
