import type * as THREE_NS from "three";
import type { OrbitControls as OrbitControlsType } from "three/examples/jsm/controls/OrbitControls.js";
import type { Track } from "@/data/album";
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
	DESK_TOP: "#1B2823",
	DESK_MAT: "#24362F",
	DESK_RIM: "#7A4B2A",
	PAPER: "#F6F2E9",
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

interface DustMote {
	x: number;
	y: number;
	z: number;
	vy: number;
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
	// Trim leading/trailing empty lines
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
	renderer.toneMapping = THREE.NoToneMapping;
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	renderer.domElement.style.display = "block";
	renderer.domElement.style.width = "100%";
	renderer.domElement.style.height = "100%";
	renderer.domElement.style.touchAction = "none";
	container.appendChild(renderer.domElement);

	const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

	const scene = new THREE.Scene();
	scene.fog = new THREE.FogExp2(0x0b1411, 0.032);

	// Camera presets (desktop vs portrait mobile)
	const PRESETS_DESKTOP: Record<
		CameraPreset,
		{ pos: [number, number, number]; target: [number, number, number] }
	> = {
		overview: { pos: [0.25, 5.7, 12.0], target: [0.0, 0.55, -0.15] },
		cd: { pos: [1.6, 3.3, 4.9], target: [-0.35, 0.55, 0.55] },
		frame: { pos: [-1.35, 2.05, 3.65], target: [-3.75, 1.25, -1.05] },
		notebook: { pos: [2.85, 4.55, 3.95], target: [3.35, 0.1, 0.7] },
		monitor: { pos: [1.3, 1.95, 3.15], target: [2.8, 1.15, -1.7] },
	};

	const PRESETS_MOBILE: Record<
		CameraPreset,
		{ pos: [number, number, number]; target: [number, number, number] }
	> = {
		overview: { pos: [0.1, 7.6, 15.2], target: [0.0, 0.45, -0.1] },
		cd: { pos: [1.3, 4.2, 6.2], target: [-0.35, 0.55, 0.55] },
		frame: { pos: [-0.8, 2.2, 4.4], target: [-3.75, 1.25, -1.05] },
		notebook: { pos: [2.75, 5.1, 4.35], target: [3.4, 0.1, 0.7] },
		monitor: { pos: [1.1, 2.0, 3.6], target: [2.8, 1.15, -1.7] },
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
				(2 * Math.atan(0.32 / Math.max(aspect, 0.36)) * 180) / Math.PI;
			return Math.min(68, Math.max(46, Math.round(needed)));
		}
		return 48;
	};

	const camera = new THREE.PerspectiveCamera(
		computeFov("overview"),
		width / height,
		0.1,
		60,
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
	controls.minPolarAngle = 0.35;
	controls.maxPolarAngle = 1.32;
	controls.minAzimuthAngle = -0.85;
	controls.maxAzimuthAngle = 0.85;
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

	// Lights: warm top-left key (from desk lamp direction) + cool-green hemisphere bounce
	const keyLight = new THREE.DirectionalLight(0xfff6e8, 2.2);
	keyLight.position.set(-6, 8, 5);
	scene.add(keyLight);

	const hemiLight = new THREE.HemisphereLight(0xe6f2ec, 0x5e7f70, 0.95);
	scene.add(hemiLight);

	const lampLight = new THREE.PointLight(0xfff0d4, 1.4, 9);
	lampLight.position.set(-4.6, 2.25, -1.8);
	scene.add(lampLight);

	// 3-step cel-shading gradient map
	const gradData = new Uint8Array([
		110, 110, 110, 255, 190, 190, 190, 255, 255, 255, 255, 255,
	]);
	const gradientMap = trackRes(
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
		return trackRes(
			new THREE.MeshToonMaterial({
				color: map ? 0xffffff : color,
				map: map ?? null,
				gradientMap,
			}),
		);
	};

	const outlineMat = trackRes(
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

	// Shared hand-drawn anime walnut wood texture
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
	const woodTex = trackRes(new THREE.CanvasTexture(woodCanvas));
	woodTex.colorSpace = THREE.SRGBColorSpace;
	woodTex.anisotropy = 4;

	// ============================================================
	// DESK BASE & MAT (y = 0 is top of desk mat)
	// ============================================================
	const deskCanvas = document.createElement("canvas");
	deskCanvas.width = 512;
	deskCanvas.height = 512;
	const dctx = deskCanvas.getContext("2d");
	if (dctx) {
		dctx.fillStyle = PALETTE.DESK_TOP;
		dctx.fillRect(0, 0, 512, 512);
		for (let i = 0; i < 14; i++) {
			dctx.beginPath();
			const y0 = i * 38;
			for (let x = 0; x <= 512; x += 16) {
				const py = y0 + Math.sin(x * 0.015 + i) * 5;
				if (x === 0) dctx.moveTo(x, py);
				else dctx.lineTo(x, py);
			}
			dctx.strokeStyle = i % 2 === 0 ? "#15201B" : "#22322C";
			dctx.lineWidth = 4;
			dctx.stroke();
		}
	}
	const deskTex = trackRes(new THREE.CanvasTexture(deskCanvas));
	deskTex.colorSpace = THREE.SRGBColorSpace;
	deskTex.anisotropy = 4;

	const deskGeo = trackRes(new RoundedBoxGeometry(13.2, 0.42, 7.2, 4, 0.14));
	const deskMat = makeToonMat(PALETTE.DESK_TOP, deskTex);
	const deskMesh = new THREE.Mesh(deskGeo, deskMat);
	deskMesh.position.set(0, -0.25, 0.15);
	addOutline(deskMesh);
	scene.add(deskMesh);

	// Desk front wood trim strip for warmth
	const deskTrimGeo = trackRes(
		new RoundedBoxGeometry(13.24, 0.12, 0.18, 2, 0.05),
	);
	const deskTrimMat = makeToonMat(PALETTE.DESK_RIM);
	const deskTrim = new THREE.Mesh(deskTrimGeo, deskTrimMat);
	deskTrim.position.set(0, -0.4, 3.72);
	addOutline(deskTrim);
	scene.add(deskTrim);

	// Desk mat with dashed emerald stitch border
	const matCanvas = document.createElement("canvas");
	matCanvas.width = 1024;
	matCanvas.height = 512;
	const mctx = matCanvas.getContext("2d");
	if (mctx) {
		mctx.fillStyle = PALETTE.DESK_MAT;
		mctx.fillRect(0, 0, 1024, 512);
		mctx.strokeStyle = PALETTE.EMERALD;
		mctx.lineWidth = 5;
		mctx.setLineDash([18, 12]);
		mctx.strokeRect(20, 20, 984, 472);
		mctx.setLineDash([]);
		// Subtle corner mountain emblem
		mctx.strokeStyle = "rgba(168, 213, 191, 0.28)";
		mctx.lineWidth = 3;
		mctx.beginPath();
		mctx.moveTo(860, 448);
		mctx.lineTo(895, 412);
		mctx.lineTo(920, 434);
		mctx.lineTo(945, 404);
		mctx.lineTo(976, 448);
		mctx.stroke();
	}
	const deskMatTex = trackRes(new THREE.CanvasTexture(matCanvas));
	deskMatTex.colorSpace = THREE.SRGBColorSpace;
	deskMatTex.anisotropy = 4;

	const matGeo = trackRes(new RoundedBoxGeometry(11.4, 0.04, 5.8, 3, 0.02));
	const matMaterial = makeToonMat(PALETTE.DESK_MAT, deskMatTex);
	const matMesh = new THREE.Mesh(matGeo, matMaterial);
	matMesh.position.set(0, -0.02, 0.25);
	addOutline(matMesh);
	scene.add(matMesh);

	// Back wooden ledge
	const ledgeGeo = trackRes(new RoundedBoxGeometry(13.2, 0.65, 0.28, 3, 0.08));
	const ledgeMat = makeToonMat(PALETTE.DESK_RIM);
	const ledgeMesh = new THREE.Mesh(ledgeGeo, ledgeMat);
	ledgeMesh.position.set(0, 0.12, -3.32);
	addOutline(ledgeMesh);
	scene.add(ledgeMesh);

	// ============================================================
	// PROP 1: 3D CEL-SHADED WOODEN CD PLAYER (center-front)
	// ============================================================
	const playerGroup = new THREE.Group();
	const playerBaseY = 0.53;
	playerGroup.position.set(-0.35, playerBaseY, 0.55);
	playerGroup.rotation.y = 0.06;
	scene.add(playerGroup);

	const bodyOffsetX = -0.4;
	const woodOffsetX = 1.85;
	const discX = -0.45;
	const discZ = -0.04;

	const bodyGeo = trackRes(new RoundedBoxGeometry(4.2, 0.9, 3.2, 5, 0.28));
	const bodyMat = makeToonMat(PALETTE.BODY_FOG);
	const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
	bodyMesh.position.set(bodyOffsetX, 0, 0);
	addOutline(bodyMesh);
	playerGroup.add(bodyMesh);

	// 4 small dark feet sitting flush on desk mat
	const footGeo = trackRes(new THREE.CylinderGeometry(0.18, 0.2, 0.1, 16));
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

	// Contact shadow underneath CD player on desk mat
	const shadowCanvas = document.createElement("canvas");
	shadowCanvas.width = 256;
	shadowCanvas.height = 256;
	const sctx = shadowCanvas.getContext("2d");
	if (sctx) {
		const grad = sctx.createRadialGradient(128, 128, 22, 128, 128, 124);
		grad.addColorStop(0, "rgba(12, 20, 17, 0.55)");
		grad.addColorStop(0.65, "rgba(12, 20, 17, 0.22)");
		grad.addColorStop(1, "rgba(12, 20, 17, 0)");
		sctx.fillStyle = grad;
		sctx.fillRect(0, 0, 256, 256);
	}
	const shadowTex = trackRes(new THREE.CanvasTexture(shadowCanvas));
	const shadowPlane = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(5.6, 4.2)),
		trackRes(
			new THREE.MeshBasicMaterial({
				map: shadowTex,
				transparent: true,
				opacity: 0.8,
				depthWrite: false,
			}),
		),
	);
	shadowPlane.rotation.x = -Math.PI / 2;
	shadowPlane.position.set(-0.08, -0.525, 0);
	shadowPlane.raycast = () => {};
	playerGroup.add(shadowPlane);

	// Recessed disc well
	const wellGeo = trackRes(new THREE.CylinderGeometry(1.36, 1.38, 0.03, 48));
	const wellMat = makeToonMat(PALETTE.TRAY_DARK);
	const wellMesh = new THREE.Mesh(wellGeo, wellMat);
	wellMesh.position.set(discX, 0.445, discZ);
	playerGroup.add(wellMesh);

	const wellRimGeo = trackRes(new THREE.TorusGeometry(1.36, 0.03, 10, 56));
	const wellRimMat = trackRes(
		new THREE.MeshBasicMaterial({ color: PALETTE.INK }),
	);
	const wellRim = new THREE.Mesh(wellRimGeo, wellRimMat);
	wellRim.rotation.x = Math.PI / 2;
	wellRim.position.set(discX, 0.46, discZ);
	playerGroup.add(wellRim);

	// Disc group
	const discGroup = new THREE.Group();
	discGroup.position.set(discX, 0.482, discZ);
	playerGroup.add(discGroup);

	const discBaseGeo = trackRes(new THREE.CylinderGeometry(1.2, 1.2, 0.025, 48));
	const discBase = new THREE.Mesh(discBaseGeo, makeToonMat(PALETTE.BODY_FOG));
	addOutline(discBase);
	registerHit(discBase, "disc");
	discGroup.add(discBase);

	const texLoader = new THREE.TextureLoader();
	const discArtTex = trackRes(texLoader.load(urls.discUrl));
	discArtTex.colorSpace = THREE.SRGBColorSpace;
	discArtTex.anisotropy = 4;

	const discTop = new THREE.Mesh(
		trackRes(new THREE.CircleGeometry(1.19, 48)),
		makeToonMat("#FFFFFF", discArtTex),
	);
	discTop.rotation.x = -Math.PI / 2;
	discTop.position.y = 0.014;
	registerHit(discTop, "disc");
	discGroup.add(discTop);

	// Holographic iridescent sectors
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
		trackRes(new THREE.RingGeometry(0.96, 1.19, 48)),
		trackRes(
			new THREE.MeshBasicMaterial({
				map: holoTex,
				transparent: true,
				opacity: 0.35,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			}),
		),
	);
	holoRing.rotation.x = -Math.PI / 2;
	holoRing.position.y = 0.017;
	holoRing.raycast = () => {};
	discGroup.add(holoRing);

	// Center emerald hub
	const hubMesh = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.18, 0.2, 0.08, 24)),
		makeToonMat(PALETTE.EMERALD),
	);
	hubMesh.position.y = 0.03;
	addOutline(hubMesh);
	registerHit(hubMesh, "disc");
	discGroup.add(hubMesh);

	const spindleMesh = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.06, 0.06, 0.095, 16)),
		makeToonMat(PALETTE.TRAY_DARK),
	);
	spindleMesh.position.y = 0.035;
	discGroup.add(spindleMesh);

	// Right walnut wood bar on CD player
	const woodGeo = trackRes(new RoundedBoxGeometry(0.9, 1.05, 3.2, 4, 0.2));
	const woodMesh = new THREE.Mesh(woodGeo, makeToonMat(PALETTE.WOOD_BASE, woodTex));
	woodMesh.position.set(woodOffsetX, 0.06, 0);
	addOutline(woodMesh);
	playerGroup.add(woodMesh);

	// Five top buttons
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

		const capMesh = new THREE.Mesh(
			trackRes(new THREE.CylinderGeometry(spec.r, spec.r * 1.04, 0.12, 24)),
			makeToonMat(spec.color),
		);
		addOutline(capMesh);
		registerHit(capMesh, spec.name);
		btnGroup.add(capMesh);

		const decalMesh = new THREE.Mesh(
			trackRes(new THREE.CircleGeometry(spec.r * 0.85, 24)),
			trackRes(
				new THREE.MeshBasicMaterial({
					map: drawButtonIcon(spec.icon, spec.color),
				}),
			),
		);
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

	// Volume knob
	const knobGroup = new THREE.Group();
	knobGroup.position.set(woodOffsetX, 0.02, 1.62);
	const knobMesh = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.24, 0.24, 0.18, 24)),
		makeToonMat(PALETTE.CREAM_BTN),
	);
	knobMesh.rotation.x = Math.PI / 2;
	addOutline(knobMesh);
	registerHit(knobMesh, "knob");
	knobGroup.add(knobMesh);

	const notchMesh = new THREE.Mesh(
		trackRes(new THREE.BoxGeometry(0.045, 0.12, 0.03)),
		trackRes(new THREE.MeshBasicMaterial({ color: PALETTE.INK })),
	);
	notchMesh.position.set(0, 0.1, 0.092);
	registerHit(notchMesh, "knob");
	knobGroup.add(notchMesh);
	playerGroup.add(knobGroup);

	// Front LCD on CD player
	const lcdCanvas = document.createElement("canvas");
	lcdCanvas.width = 512;
	lcdCanvas.height = 128;
	const lctx = lcdCanvas.getContext("2d");
	const lcdTex = trackRes(new THREE.CanvasTexture(lcdCanvas));
	lcdTex.colorSpace = THREE.SRGBColorSpace;

	const lcdBezel = new THREE.Mesh(
		trackRes(new RoundedBoxGeometry(1.66, 0.48, 0.06, 3, 0.06)),
		makeToonMat(PALETTE.TRAY_DARK),
	);
	lcdBezel.position.set(-0.92, 0.06, 1.595);
	addOutline(lcdBezel);
	playerGroup.add(lcdBezel);

	const lcdPlane = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(1.52, 0.36)),
		trackRes(new THREE.MeshBasicMaterial({ map: lcdTex })),
	);
	lcdPlane.position.set(-0.92, 0.06, 1.628);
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
	const grilleTex = trackRes(new THREE.CanvasTexture(grilleCanvas));
	grilleTex.colorSpace = THREE.SRGBColorSpace;
	const grilleMesh = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(1.06, 0.44)),
		trackRes(new THREE.MeshBasicMaterial({ map: grilleTex })),
	);
	grilleMesh.position.set(0.66, 0.06, 1.602);
	playerGroup.add(grilleMesh);

	// Glass flip lid
	const lidPivot = new THREE.Group();
	lidPivot.position.set(discX, 0.51, discZ - 1.44);
	playerGroup.add(lidPivot);

	const lidSize = 2.86;
	const lidGeo = trackRes(new THREE.BoxGeometry(lidSize, 0.06, lidSize));
	const lidMesh = new THREE.Mesh(
		lidGeo,
		trackRes(
			new THREE.MeshPhysicalMaterial({
				color: PALETTE.EMERALD_LIGHT,
				transparent: true,
				opacity: 0.28,
				roughness: 0.1,
				metalness: 0.05,
				depthWrite: false,
			}),
		),
	);
	lidMesh.position.set(0, 0.03, lidSize / 2);
	registerHit(lidMesh, "lid");
	lidPivot.add(lidMesh);

	const lidEdges = new THREE.LineSegments(
		trackRes(new THREE.EdgesGeometry(lidGeo)),
		trackRes(
			new THREE.LineBasicMaterial({
				color: PALETTE.INK,
				transparent: true,
				opacity: 0.6,
			}),
		),
	);
	lidMesh.add(lidEdges);

	const stripMat = trackRes(
		new THREE.MeshBasicMaterial({
			color: 0xffffff,
			transparent: true,
			opacity: 0.55,
			depthWrite: false,
			side: THREE.DoubleSide,
		}),
	);
	const strip1 = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(0.28, 2.35)),
		stripMat,
	);
	strip1.rotation.x = -Math.PI / 2;
	strip1.rotation.z = 0.62;
	strip1.position.set(-0.28, 0.034, lidSize / 2 - 0.1);
	strip1.raycast = () => {};
	lidPivot.add(strip1);

	const strip2 = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(0.11, 2.15)),
		stripMat,
	);
	strip2.rotation.x = -Math.PI / 2;
	strip2.rotation.z = 0.62;
	strip2.position.set(0.06, 0.034, lidSize / 2 + 0.04);
	strip2.raycast = () => {};
	lidPivot.add(strip2);

	// ============================================================
	// PROP 2: WOODEN EASEL FRAME (Original Cover Art, back-left)
	// ============================================================
	const frameRoot = new THREE.Group();
	frameRoot.position.set(-3.85, 0, -1.05);
	frameRoot.rotation.y = 0.36;
	scene.add(frameRoot);

	const frameTilt = new THREE.Group();
	frameTilt.position.set(0, 1.38, 0);
	frameTilt.rotation.x = -0.15;
	frameRoot.add(frameTilt);

	const frameOuter = new THREE.Mesh(
		trackRes(new RoundedBoxGeometry(2.75, 2.75, 0.16, 3, 0.06)),
		makeToonMat(PALETTE.WOOD_BASE, woodTex),
	);
	addOutline(frameOuter);
	registerHit(frameOuter, "prop-frame");
	frameTilt.add(frameOuter);

	// Cream mat board
	const matBoard = new THREE.Mesh(
		trackRes(new THREE.BoxGeometry(2.36, 2.36, 0.03)),
		makeToonMat(PALETTE.PAPER),
	);
	matBoard.position.set(0, 0, 0.078);
	registerHit(matBoard, "prop-frame");
	frameTilt.add(matBoard);

	// Original album cover texture (MeshBasicMaterial preserves dark luminous eyes)
	const coverTex = trackRes(texLoader.load(urls.coverUrl));
	coverTex.colorSpace = THREE.SRGBColorSpace;
	coverTex.anisotropy = maxAniso;

	const coverPlane = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(2.1, 2.1)),
		trackRes(new THREE.MeshBasicMaterial({ map: coverTex })),
	);
	coverPlane.position.set(0, 0.03, 0.096);
	registerHit(coverPlane, "prop-frame");
	frameTilt.add(coverPlane);

	// Glass sheen strips over frame
	const frameSheenMat = trackRes(
		new THREE.MeshBasicMaterial({
			color: 0xffffff,
			transparent: true,
			opacity: 0.14,
			depthWrite: false,
		}),
	);
	const fSheen1 = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(0.18, 2.3)),
		frameSheenMat,
	);
	fSheen1.position.set(-0.42, 0.02, 0.102);
	fSheen1.rotation.z = -0.52;
	fSheen1.raycast = () => {};
	frameTilt.add(fSheen1);

	const fSheen2 = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(0.07, 2.1)),
		frameSheenMat,
	);
	fSheen2.position.set(-0.18, 0.0, 0.102);
	fSheen2.rotation.z = -0.52;
	fSheen2.raycast = () => {};
	frameTilt.add(fSheen2);

	// Small emerald plaque at bottom of frame
	const plaqueCanvas = document.createElement("canvas");
	plaqueCanvas.width = 256;
	plaqueCanvas.height = 48;
	const pctx = plaqueCanvas.getContext("2d");
	if (pctx) {
		pctx.fillStyle = PALETTE.INK;
		pctx.fillRect(0, 0, 256, 48);
		pctx.strokeStyle = PALETTE.EMERALD;
		pctx.lineWidth = 3;
		pctx.strokeRect(3, 3, 250, 42);
		pctx.fillStyle = PALETTE.LCD_TEXT;
		pctx.font = 'bold 22px "Noto Serif SC", serif';
		pctx.textAlign = "center";
		pctx.textBaseline = "middle";
		pctx.fillText("观 山 杯 · 诗 岸", 128, 25);
	}
	const plaqueTex = trackRes(new THREE.CanvasTexture(plaqueCanvas));
	plaqueTex.colorSpace = THREE.SRGBColorSpace;
	const plaqueMesh = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(0.95, 0.18)),
		trackRes(new THREE.MeshBasicMaterial({ map: plaqueTex })),
	);
	plaqueMesh.position.set(0, -1.11, 0.098);
	registerHit(plaqueMesh, "prop-frame");
	frameTilt.add(plaqueMesh);

	// Easel kickstand leg behind frame
	const legMesh = new THREE.Mesh(
		trackRes(new RoundedBoxGeometry(0.28, 2.25, 0.12, 2, 0.03)),
		makeToonMat(PALETTE.WOOD_DARK),
	);
	legMesh.position.set(0, 0.98, -0.56);
	legMesh.rotation.x = 0.42;
	addOutline(legMesh);
	registerHit(legMesh, "prop-frame");
	frameRoot.add(legMesh);

	// ============================================================
	// PROP 3: OPEN LYRICS NOTEBOOK (front-right)
	// ============================================================
	const notebookGroup = new THREE.Group();
	notebookGroup.position.set(3.55, 0.02, 0.65);
	notebookGroup.rotation.y = -0.28;
	scene.add(notebookGroup);

	// Hardcover
	const nbCover = new THREE.Mesh(
		trackRes(new RoundedBoxGeometry(3.9, 0.09, 2.72, 3, 0.03)),
		makeToonMat(PALETTE.INK),
	);
	nbCover.position.set(0, 0.045, 0);
	addOutline(nbCover);
	registerHit(nbCover, "prop-notebook");
	notebookGroup.add(nbCover);

	// Cream paper block
	const nbPages = new THREE.Mesh(
		trackRes(new RoundedBoxGeometry(3.7, 0.08, 2.55, 3, 0.02)),
		makeToonMat(PALETTE.PAPER),
	);
	nbPages.position.set(0, 0.1, 0);
	addOutline(nbPages);
	registerHit(nbPages, "prop-notebook");
	notebookGroup.add(nbPages);

	// High-res CanvasTexture (1024x768) for track index + lyrics page
	const nbCanvas = document.createElement("canvas");
	nbCanvas.width = 1024;
	nbCanvas.height = 768;
	const nctx = nbCanvas.getContext("2d");
	const nbTex = trackRes(new THREE.CanvasTexture(nbCanvas));
	nbTex.colorSpace = THREE.SRGBColorSpace;
	nbTex.anisotropy = maxAniso;

	const nbSurface = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(3.66, 2.52)),
		trackRes(new THREE.MeshBasicMaterial({ map: nbTex })),
	);
	nbSurface.rotation.x = -Math.PI / 2;
	nbSurface.position.set(0, 0.143, 0);
	registerHit(nbSurface, "prop-notebook");
	notebookGroup.add(nbSurface);

	// Emerald ribbon bookmark hanging off bottom spine
	const ribbonMesh = new THREE.Mesh(
		trackRes(new THREE.BoxGeometry(0.11, 0.015, 0.55)),
		makeToonMat(PALETTE.EMERALD),
	);
	ribbonMesh.position.set(0.02, 0.02, 1.48);
	ribbonMesh.rotation.y = 0.08;
	addOutline(ribbonMesh);
	registerHit(ribbonMesh, "prop-notebook");
	notebookGroup.add(ribbonMesh);

	// Cel-shaded pen beside notebook
	const penGroup = new THREE.Group();
	penGroup.position.set(2.22, 0.075, 0.3);
	penGroup.rotation.y = 0.22;
	const penBody = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.06, 0.06, 1.9, 12)),
		makeToonMat(PALETTE.TRAY_DARK),
	);
	penBody.rotation.x = Math.PI / 2;
	addOutline(penBody);
	penGroup.add(penBody);
	const penTip = new THREE.Mesh(
		trackRes(new THREE.ConeGeometry(0.06, 0.28, 12)),
		makeToonMat(PALETTE.EMERALD),
	);
	penTip.rotation.x = Math.PI / 2;
	penTip.position.z = 1.09;
	addOutline(penTip);
	penGroup.add(penTip);
	notebookGroup.add(penGroup);

	// ============================================================
	// PROP 4: RETRO MINI MONITOR (back-right)
	// ============================================================
	const monitorGroup = new THREE.Group();
	monitorGroup.position.set(2.85, 0, -1.75);
	monitorGroup.rotation.y = -0.3;
	scene.add(monitorGroup);

	const monBase = new THREE.Mesh(
		trackRes(new RoundedBoxGeometry(1.5, 0.12, 1.1, 3, 0.04)),
		makeToonMat(PALETTE.TRAY_DARK),
	);
	monBase.position.set(0, 0.06, 0);
	addOutline(monBase);
	registerHit(monBase, "prop-monitor");
	monitorGroup.add(monBase);

	const monNeck = new THREE.Mesh(
		trackRes(new RoundedBoxGeometry(0.45, 0.42, 0.36, 2, 0.04)),
		makeToonMat(PALETTE.TRAY_DARK),
	);
	monNeck.position.set(0, 0.28, -0.14);
	addOutline(monNeck);
	registerHit(monNeck, "prop-monitor");
	monitorGroup.add(monNeck);

	const monCasing = new THREE.Mesh(
		trackRes(new RoundedBoxGeometry(2.6, 1.85, 0.92, 4, 0.16)),
		makeToonMat(PALETTE.BODY_FOG),
	);
	monCasing.position.set(0, 1.28, 0);
	addOutline(monCasing);
	registerHit(monCasing, "prop-monitor");
	monitorGroup.add(monCasing);

	const monBezel = new THREE.Mesh(
		trackRes(new RoundedBoxGeometry(2.3, 1.56, 0.06, 3, 0.06)),
		makeToonMat(PALETTE.TRAY_DARK),
	);
	monBezel.position.set(0, 1.3, 0.45);
	addOutline(monBezel);
	registerHit(monBezel, "prop-monitor");
	monitorGroup.add(monBezel);

	// Monitor power LED
	const monLed = new THREE.Mesh(
		trackRes(new THREE.SphereGeometry(0.04, 12, 12)),
		trackRes(new THREE.MeshBasicMaterial({ color: PALETTE.LCD_TEXT })),
	);
	monLed.position.set(0.98, 0.48, 0.47);
	monitorGroup.add(monLed);

	const monCanvas = document.createElement("canvas");
	monCanvas.width = 640;
	monCanvas.height = 448;
	const monCtx = monCanvas.getContext("2d");
	const monTex = trackRes(new THREE.CanvasTexture(monCanvas));
	monTex.colorSpace = THREE.SRGBColorSpace;
	monTex.anisotropy = maxAniso;

	const monScreen = new THREE.Mesh(
		trackRes(new THREE.PlaneGeometry(2.14, 1.42)),
		trackRes(new THREE.MeshBasicMaterial({ map: monTex })),
	);
	monScreen.position.set(0, 1.3, 0.484);
	registerHit(monScreen, "prop-monitor");
	monitorGroup.add(monScreen);

	// ============================================================
	// PROP 5: GUANSHAN CUP MINIATURE & DESK LAMP
	// ============================================================
	const cupGroup = new THREE.Group();
	cupGroup.position.set(-1.35, 0, -1.8);
	scene.add(cupGroup);

	const coaster = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.68, 0.72, 0.14, 28)),
		makeToonMat(PALETTE.WOOD_BASE, woodTex),
	);
	coaster.position.y = 0.07;
	addOutline(coaster);
	registerHit(coaster, "prop-cup");
	cupGroup.add(coaster);

	// Miniature faceted emerald mountain + snow cap inside cup
	const mtnGroup = new THREE.Group();
	mtnGroup.position.set(0, 0.16, 0);
	const mtnMain = new THREE.Mesh(
		trackRes(new THREE.ConeGeometry(0.36, 0.46, 6)),
		makeToonMat(PALETTE.EMERALD),
	);
	mtnMain.position.set(0, 0.23, 0);
	addOutline(mtnMain);
	registerHit(mtnMain, "prop-cup");
	mtnGroup.add(mtnMain);

	const mtnSnow = new THREE.Mesh(
		trackRes(new THREE.ConeGeometry(0.15, 0.19, 6)),
		makeToonMat(PALETTE.BODY_FOG),
	);
	mtnSnow.position.set(0, 0.37, 0);
	registerHit(mtnSnow, "prop-cup");
	mtnGroup.add(mtnSnow);

	const mtnSide = new THREE.Mesh(
		trackRes(new THREE.ConeGeometry(0.22, 0.3, 5)),
		makeToonMat(PALETTE.EMERALD),
	);
	mtnSide.position.set(-0.2, 0.15, 0.12);
	addOutline(mtnSide);
	registerHit(mtnSide, "prop-cup");
	mtnGroup.add(mtnSide);
	cupGroup.add(mtnGroup);

	// Translucent emerald glass cylinder around mountain
	const glassGeo = trackRes(
		new THREE.CylinderGeometry(0.56, 0.56, 0.96, 32, 1, true),
	);
	const glassMat = trackRes(
		new THREE.MeshPhysicalMaterial({
			color: PALETTE.EMERALD_LIGHT,
			transparent: true,
			opacity: 0.34,
			roughness: 0.12,
			metalness: 0.05,
			side: THREE.DoubleSide,
			depthWrite: false,
		}),
	);
	const glassWall = new THREE.Mesh(glassGeo, glassMat);
	glassWall.position.y = 0.63;
	registerHit(glassWall, "prop-cup");
	cupGroup.add(glassWall);

	const glassBottom = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.56, 0.56, 0.08, 32)),
		glassMat,
	);
	glassBottom.position.y = 0.17;
	registerHit(glassBottom, "prop-cup");
	cupGroup.add(glassBottom);

	const cupRim = new THREE.Mesh(
		trackRes(new THREE.TorusGeometry(0.56, 0.018, 8, 36)),
		trackRes(
			new THREE.MeshBasicMaterial({
				color: PALETTE.INK,
				transparent: true,
				opacity: 0.65,
			}),
		),
	);
	cupRim.rotation.x = Math.PI / 2;
	cupRim.position.y = 1.11;
	cupGroup.add(cupRim);

	// Desk lamp (back-left)
	const lampGroup = new THREE.Group();
	lampGroup.position.set(-5.1, 0, -2.25);
	lampGroup.rotation.y = 0.45;
	scene.add(lampGroup);

	const lampBase = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.5, 0.58, 0.12, 24)),
		makeToonMat(PALETTE.INK),
	);
	lampBase.position.y = 0.06;
	addOutline(lampBase);
	lampGroup.add(lampBase);

	const lampPost = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.05, 0.06, 2.35, 12)),
		makeToonMat(PALETTE.TRAY_DARK),
	);
	lampPost.position.set(0, 1.22, 0);
	addOutline(lampPost);
	lampGroup.add(lampPost);

	const lampArm = new THREE.Mesh(
		trackRes(new THREE.CylinderGeometry(0.045, 0.045, 0.85, 12)),
		makeToonMat(PALETTE.TRAY_DARK),
	);
	lampArm.position.set(0.28, 2.48, 0.2);
	lampArm.rotation.z = -0.78;
	lampArm.rotation.x = 0.35;
	addOutline(lampArm);
	lampGroup.add(lampArm);

	const lampShade = new THREE.Mesh(
		trackRes(new THREE.ConeGeometry(0.56, 0.65, 24, 1, false)),
		makeToonMat(PALETTE.INK),
	);
	lampShade.position.set(0.58, 2.45, 0.38);
	lampShade.rotation.z = -0.35;
	lampShade.rotation.x = 0.25;
	addOutline(lampShade);
	lampGroup.add(lampShade);

	const bulbGlowCanvas = document.createElement("canvas");
	bulbGlowCanvas.width = 128;
	bulbGlowCanvas.height = 128;
	const bctx = bulbGlowCanvas.getContext("2d");
	if (bctx) {
		const bg = bctx.createRadialGradient(64, 64, 4, 64, 64, 60);
		bg.addColorStop(0, "rgba(255, 246, 224, 0.85)");
		bg.addColorStop(0.5, "rgba(168, 213, 191, 0.25)");
		bg.addColorStop(1, "rgba(168, 213, 191, 0)");
		bctx.fillStyle = bg;
		bctx.fillRect(0, 0, 128, 128);
	}
	const bulbSprite = new THREE.Sprite(
		trackRes(
			new THREE.SpriteMaterial({
				map: trackRes(new THREE.CanvasTexture(bulbGlowCanvas)),
				transparent: true,
				depthWrite: false,
				blending: THREE.AdditiveBlending,
			}),
		),
	);
	bulbSprite.position.set(0.58, 2.15, 0.38);
	bulbSprite.scale.set(1.8, 1.8, 1);
	bulbSprite.raycast = () => {};
	lampGroup.add(bulbSprite);

	// ============================================================
	// CUP MIST SPRITES, DESK DUST MOTES & FLOATING MUSIC NOTES
	// ============================================================
	const mistCanvas = document.createElement("canvas");
	mistCanvas.width = 128;
	mistCanvas.height = 128;
	const mistCtx = mistCanvas.getContext("2d");
	if (mistCtx) {
		const g = mistCtx.createRadialGradient(64, 64, 4, 64, 64, 60);
		g.addColorStop(0, "rgba(237, 241, 234, 0.9)");
		g.addColorStop(0.55, "rgba(168, 213, 191, 0.3)");
		g.addColorStop(1, "rgba(168, 213, 191, 0)");
		mistCtx.fillStyle = g;
		mistCtx.fillRect(0, 0, 128, 128);
	}
	const mistTex = trackRes(new THREE.CanvasTexture(mistCanvas));
	const cupMists: CupMist[] = [];
	for (let i = 0; i < 8; i++) {
		const smat = trackRes(
			new THREE.SpriteMaterial({
				map: mistTex,
				transparent: true,
				opacity: 0.22,
				depthWrite: false,
			}),
		);
		const sp = new THREE.Sprite(smat);
		const ang = (i / 8) * Math.PI * 2;
		const r = 0.45 + (i % 3) * 0.25;
		const bx = Math.cos(ang) * r;
		const bz = Math.sin(ang) * r;
		const by = 0.22 + (i % 4) * 0.24;
		sp.position.set(bx, by, bz);
		const sc = 0.7 + (i % 3) * 0.25;
		sp.scale.set(sc * 1.4, sc * 0.75, 1);
		sp.raycast = () => {};
		cupGroup.add(sp);
		cupMists.push({
			sprite: sp,
			baseX: bx,
			baseY: by,
			baseZ: bz,
			speed: 0.4 + (i % 4) * 0.1,
			phase: i * 0.9,
		});
	}

	// 60 3D floating dust motes above the desk
	const moteCount = 60;
	const motePositions = new Float32Array(moteCount * 3);
	const motes: DustMote[] = [];
	for (let i = 0; i < moteCount; i++) {
		const x = (Math.random() - 0.5) * 12.5;
		const y = 0.2 + Math.random() * 4.5;
		const z = -2.8 + Math.random() * 6.2;
		motes.push({
			x,
			y,
			z,
			vy: 0.12 + Math.random() * 0.18,
			phase: Math.random() * Math.PI * 2,
		});
		motePositions[i * 3] = x;
		motePositions[i * 3 + 1] = y;
		motePositions[i * 3 + 2] = z;
	}
	const moteGeo = trackRes(new THREE.BufferGeometry());
	moteGeo.setAttribute(
		"position",
		new THREE.BufferAttribute(motePositions, 3),
	);
	const moteMat = trackRes(
		new THREE.PointsMaterial({
			color: 0x9ff2c8,
			size: 0.08,
			map: mistTex,
			transparent: true,
			opacity: 0.45,
			depthWrite: false,
			blending: THREE.AdditiveBlending,
		}),
	);
	const motePoints = new THREE.Points(moteGeo, moteMat);
	motePoints.raycast = () => {};
	if (!reducedMotion) {
		scene.add(motePoints);
	}

	// Floating music note sprites while CD player is playing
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
			ctx.lineJoin = "round";
			ctx.lineWidth = 12;
			ctx.strokeStyle = PALETTE.INK;
			ctx.strokeText(sym, 64, 68);
			ctx.fillStyle = PALETTE.EMERALD;
			ctx.fillText(sym, 64, 68);
			ctx.fillStyle = PALETTE.CREAM_BTN;
			ctx.beginPath();
			ctx.arc(52, 48, 5, 0, Math.PI * 2);
			ctx.fill();
		}
		const t = trackRes(new THREE.CanvasTexture(nc));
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
			discX + (Math.random() - 0.5) * 1.4,
			0.75,
			discZ + (Math.random() - 0.5) * 1.1,
		);
		const baseScale = 0.34 + Math.random() * 0.1;
		sprite.scale.set(baseScale, baseScale, 1);
		sprite.raycast = () => {};
		playerGroup.add(sprite);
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

	// ============================================================
	// RAYCASTING & VOLUME KNOB DRAG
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

		// Paper background
		nctx.fillStyle = PALETTE.PAPER;
		nctx.fillRect(0, 0, 1024, 768);

		// Subtle ruled notebook lines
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

		// Center spine fold shadow
		const spineGrad = nctx.createLinearGradient(492, 0, 532, 0);
		spineGrad.addColorStop(0, "rgba(30, 43, 38, 0)");
		spineGrad.addColorStop(0.5, "rgba(30, 43, 38, 0.22)");
		spineGrad.addColorStop(1, "rgba(30, 43, 38, 0)");
		nctx.fillStyle = spineGrad;
		nctx.fillRect(492, 0, 40, 768);

		nctx.strokeStyle = "rgba(30, 43, 38, 0.35)";
		nctx.lineWidth = 2;
		nctx.beginPath();
		nctx.moveTo(512, 16);
		nctx.lineTo(512, 752);
		nctx.stroke();

		// --- LEFT PAGE: Album Header + 5-Track Index + Mountain Sketch ---
		nctx.fillStyle = PALETTE.INK;
		nctx.font = 'bold 36px "Noto Serif SC", "Songti SC", serif';
		nctx.textBaseline = "top";
		nctx.textAlign = "left";
		nctx.fillText("观山杯 · 歌词本", 58, 52);

		nctx.fillStyle = "#3B785B";
		nctx.font = '20px "Noto Serif SC", "Songti SC", serif';
		nctx.fillText(`${st.albumTitle} · ${st.vocal} 演唱`, 58, 102);

		// Track list
		const listStartY = 176;
		const rowStep = 76;
		for (let i = 0; i < st.tracks.length; i++) {
			const trk = st.tracks[i];
			const ry = listStartY + i * rowStep;
			const isActive = trk.no === st.trackNo;

			if (isActive) {
				nctx.fillStyle = "rgba(95, 163, 131, 0.14)";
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

			nctx.fillStyle = "rgba(30, 43, 38, 0.58)";
			nctx.font = '20px "JetBrains Mono", monospace';
			nctx.textAlign = "right";
			nctx.fillText(formatDuration(trk.duration), 460, ry + 8);
			nctx.textAlign = "left";
		}

		// Minimal ink mountain sketch in left page footer
		nctx.strokeStyle = "rgba(30, 43, 38, 0.45)";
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

		// --- RIGHT PAGE: Active Track Lyrics ---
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

		// Page indicator footer
		nctx.fillStyle = "rgba(30, 43, 38, 0.65)";
		nctx.font = '20px "JetBrains Mono", monospace';
		nctx.textAlign = "right";
		nctx.fillText(`${notebookPage + 1} / ${notebookPageCount}`, 964, 706);
		nctx.textAlign = "left";

		nbTex.needsUpdate = true;
	};

	// Animation state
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
		monCtx.fillRect(0, 0, 640, 448);

		// Scanlines
		monCtx.fillStyle = "rgba(159, 242, 200, 0.035)";
		for (let y = 0; y < 448; y += 4) {
			monCtx.fillRect(0, y, 640, 1);
		}

		// Top bar
		monCtx.fillStyle = PALETTE.LCD_TEXT;
		monCtx.font = 'bold 24px "JetBrains Mono", monospace';
		monCtx.textBaseline = "top";
		monCtx.textAlign = "left";
		const trkStr = `TRK ${st.trackNo.toString().padStart(2, "0")}  ${formatDuration(st.time)}`;
		monCtx.fillText(trkStr, 28, 24);

		monCtx.textAlign = "right";
		monCtx.fillStyle = st.playing ? PALETTE.LCD_TEXT : PALETTE.EMERALD_LIGHT;
		monCtx.fillText(
			`${st.playing ? "PLAYING" : "PAUSED"} · ${st.loop === "one" ? "RPT1" : "ALL"}`,
			612,
			24,
		);

		monCtx.strokeStyle = "rgba(95, 163, 131, 0.45)";
		monCtx.lineWidth = 2;
		monCtx.beginPath();
		monCtx.moveTo(28, 62);
		monCtx.lineTo(612, 62);
		monCtx.stroke();

		// Center track title & rotating lyric line
		monCtx.textAlign = "center";
		monCtx.fillStyle = PALETTE.EMERALD_LIGHT;
		monCtx.font = '24px "Noto Serif SC", serif';
		monCtx.fillText(`${st.trackTitle} · ${st.vocal}`, 320, 92);

		monCtx.fillStyle = PALETTE.BODY_FOG;
		monCtx.font = 'bold 34px "Noto Serif SC", serif';
		const lyric = st.activeLyricLine || st.albumTitle;
		if (lyric.length <= 14) {
			monCtx.fillText(lyric, 320, 162);
		} else {
			const mid = Math.ceil(lyric.length / 2);
			monCtx.fillText(lyric.slice(0, mid), 320, 142);
			monCtx.fillText(lyric.slice(mid), 320, 190);
		}

		// Mountain silhouette spectrum at bottom
		const baseY = 392;
		const maxH = 115 + rms * 28;
		monCtx.beginPath();
		monCtx.moveTo(28, baseY);
		for (let i = 0; i < smoothedPeaks.length; i++) {
			const x = 28 + (i / (smoothedPeaks.length - 1)) * 584;
			const env =
				0.32 + 0.68 * Math.sin((i / (smoothedPeaks.length - 1)) * Math.PI);
			const h = 10 + smoothedPeaks[i] * maxH * env;
			monCtx.lineTo(x, baseY - h);
		}
		monCtx.lineTo(612, baseY);
		monCtx.closePath();
		monCtx.fillStyle = "rgba(95, 163, 131, 0.45)";
		monCtx.fill();
		monCtx.strokeStyle = PALETTE.LCD_TEXT;
		monCtx.lineWidth = 2.5;
		monCtx.stroke();

		// Progress bar at bottom
		const ratio =
			st.duration > 0 ? Math.min(1, Math.max(0, st.time / st.duration)) : 0;
		monCtx.fillStyle = "rgba(159, 242, 200, 0.18)";
		monCtx.fillRect(28, 412, 584, 8);
		monCtx.fillStyle = PALETTE.EMERALD;
		monCtx.fillRect(28, 412, 584 * ratio, 8);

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

		// Disc spin speed
		const targetSpeed = st.playing ? (reducedMotion ? 0.8 : 2.2) : 0;
		discSpeed += (targetSpeed - discSpeed) * Math.min(1, dt * 4.5);
		discGroup.rotation.y -= discSpeed * dt;

		// Subtle mechanical micro-vibration when playing on desk
		if (st.playing && !reducedMotion) {
			playerGroup.position.y = playerBaseY + Math.sin(elapsed * 28) * 0.002;
		} else {
			playerGroup.position.y = playerBaseY;
		}

		// Lid spring animation
		const targetLid = lidOpen ? (-100 * Math.PI) / 180 : 0;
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
			const targetY = btn.baseY + (btn.hover ? 0.02 : 0) - p * 0.04;
			btn.mesh.position.y +=
				(targetY - btn.mesh.position.y) * Math.min(1, dt * 18);
			const sy = 1 - p * 0.08;
			btn.mesh.scale.set(1, sy, 1);
		}

		// Volume knob rotation
		knobGroup.rotation.z = -(st.volume - 0.5) * 2.4;

		// Cup mist drift & cup chime pulse
		const cupGlowActive = now < cupPulseUntil;
		glassMat.opacity = cupGlowActive ? 0.52 : 0.34;
		for (const m of cupMists) {
			m.sprite.material.opacity = cupGlowActive ? 0.38 : 0.22;
			if (!reducedMotion) {
				m.sprite.position.x =
					m.baseX + Math.sin(elapsed * m.speed + m.phase) * 0.14;
				m.sprite.position.z =
					m.baseZ + Math.cos(elapsed * m.speed * 0.8 + m.phase) * 0.12;
				m.sprite.position.y =
					m.baseY + Math.sin(elapsed * 0.9 + m.phase) * 0.04;
			}
		}

		// Desk 3D dust motes
		if (!reducedMotion) {
			const posAttr = moteGeo.getAttribute(
				"position",
			) as THREE_NS.BufferAttribute;
			const boost = st.playing ? 1 + rms * 1.4 : 1;
			for (let i = 0; i < motes.length; i++) {
				const m = motes[i];
				m.y += m.vy * dt * boost;
				m.x += Math.sin(elapsed * 0.8 + m.phase) * 0.05 * dt;
				if (m.y > 4.8) {
					m.y = 0.2;
				}
				posAttr.setXYZ(i, m.x, m.y, m.z);
			}
			posAttr.needsUpdate = true;
			moteMat.opacity = st.playing ? 0.42 + rms * 0.3 : 0.32;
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
				playerGroup.remove(n.sprite);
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

		// Smooth camera preset transition or gentle overview auto-return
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

		// Notebook updates only when dirty; LCD & monitor update ~20fps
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
