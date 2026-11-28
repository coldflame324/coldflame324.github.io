import { type Track, album } from "@/data/album";

export type LoopMode = "all" | "one";
export type AlbumEvent = "state" | "track" | "time";

type Listener = () => void;

const VOLUME_STORAGE_KEY = "coldflame-album-volume";
const SESSION_STORAGE_KEY = "coldflame-album-session";
const DEFAULT_VOLUME = 0.7;

interface SavedSession {
	index: number;
	time: number;
	wasPlaying: boolean;
	loop: LoopMode;
	activated: boolean;
}

declare global {
	interface Window {
		__coldflameAlbum?: AlbumPlayerController;
	}
}

function loadSavedVolume(): number {
	try {
		const raw = localStorage.getItem(VOLUME_STORAGE_KEY);
		if (raw !== null) {
			const parsed = Number.parseFloat(raw);
			if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
				return parsed;
			}
		}
	} catch {
		// ignore storage errors
	}
	return DEFAULT_VOLUME;
}

function saveVolume(vol: number): void {
	try {
		localStorage.setItem(VOLUME_STORAGE_KEY, vol.toFixed(2));
	} catch {
		// ignore storage errors
	}
}

function loadSavedSession(): SavedSession | null {
	try {
		const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as Partial<SavedSession>;
		if (typeof parsed.index !== "number") return null;
		return {
			index: parsed.index,
			time: typeof parsed.time === "number" && parsed.time >= 0 ? parsed.time : 0,
			wasPlaying: Boolean(parsed.wasPlaying),
			loop: parsed.loop === "one" ? "one" : "all",
			activated: Boolean(parsed.activated),
		};
	} catch {
		return null;
	}
}

class AlbumPlayerController {
	readonly tracks: Track[] = album.tracks;
	index = 0;
	playing = false;
	volume: number = DEFAULT_VOLUME;
	loop: LoopMode = "all";
	hasActivated = false;
	resumePending = false;

	private audio: HTMLAudioElement;
	private audioCtx: AudioContext | null = null;
	private analyser: AnalyserNode | null = null;
	private sourceCreated = false;
	private lastSessionSave = 0;
	private listeners: Record<AlbumEvent, Set<Listener>> = {
		state: new Set(),
		track: new Set(),
		time: new Set(),
	};

	constructor() {
		this.volume = loadSavedVolume();

		const existing = document.getElementById(
			"coldflame-album-audio",
		) as HTMLAudioElement | null;
		if (existing) {
			this.audio = existing;
		} else {
			this.audio = document.createElement("audio");
			this.audio.id = "coldflame-album-audio";
			this.audio.preload = "metadata";
			this.audio.crossOrigin = "anonymous";
			this.audio.style.display = "none";
			document.body.appendChild(this.audio);
		}

		this.audio.volume = this.volume;

		const saved = loadSavedSession();
		if (saved && this.tracks.length > 0) {
			const safeIndex = Math.max(
				0,
				Math.min(this.tracks.length - 1, Math.floor(saved.index)),
			);
			this.index = safeIndex;
			this.loop = saved.loop;
			this.hasActivated = saved.activated;
			this.audio.src = this.tracks[this.index].src;

			if (saved.time > 0) {
				const restoreTime = saved.time;
				this.audio.addEventListener(
					"loadedmetadata",
					() => {
						if (
							Number.isFinite(this.audio.duration) &&
							restoreTime < this.audio.duration
						) {
							this.audio.currentTime = restoreTime;
							this.emit("time");
						}
					},
					{ once: true },
				);
			}
		} else if (!this.audio.src && this.tracks.length > 0) {
			this.audio.src = this.tracks[0].src;
		}

		this.bindAudioEvents();
		this.bindPersistenceEvents();
		this.setupMediaSessionHandlers();
		this.updateMediaSessionMetadata();

		if (saved?.wasPlaying) {
			this.attemptAutoResume();
		}
	}

	private attemptAutoResume(): void {
		const tryPlay = () => {
			void this.audio
				.play()
				.then(() => {
					this.resumePending = false;
					this.emit("state");
				})
				.catch(() => {
					this.resumePending = true;
					this.emit("state");
				});
		};

		tryPlay();

		const onFirstGesture = (e: PointerEvent) => {
			const target = e.target as HTMLElement | null;
			if (target?.closest("[data-album-play-control]")) {
				return;
			}
			if (this.resumePending) {
				this.play();
			} else if (this.playing && !this.sourceCreated) {
				this.ensureAudioGraph();
			}
		};
		document.addEventListener("pointerdown", onFirstGesture, { once: true });
	}

	private bindAudioEvents(): void {
		this.audio.addEventListener("play", () => {
			this.playing = true;
			this.hasActivated = true;
			this.resumePending = false;
			this.updateMediaSessionPlaybackState();
			this.emit("state");
		});

		this.audio.addEventListener("pause", () => {
			this.playing = false;
			this.updateMediaSessionPlaybackState();
			this.saveSession();
			this.emit("state");
		});

		this.audio.addEventListener("timeupdate", () => {
			if (this.playing) {
				const now = performance.now();
				if (now - this.lastSessionSave >= 2000) {
					this.lastSessionSave = now;
					this.saveSession();
				}
			}
			this.emit("time");
		});

		this.audio.addEventListener("loadedmetadata", () => {
			this.emit("time");
		});

		this.audio.addEventListener("ended", () => {
			if (this.loop === "one") {
				this.audio.currentTime = 0;
				void this.startPlayback();
			} else {
				this.next();
			}
		});
	}

	private bindPersistenceEvents(): void {
		window.addEventListener("pagehide", () => {
			this.saveSession();
		});
		document.addEventListener("visibilitychange", () => {
			if (document.visibilityState === "hidden") {
				this.saveSession();
			}
		});
	}

	saveSession(): void {
		try {
			const payload: SavedSession = {
				index: this.index,
				time: this.getTime(),
				wasPlaying: this.playing || this.resumePending,
				loop: this.loop,
				activated: this.hasActivated,
			};
			sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
		} catch {
			// ignore storage errors
		}
	}

	private ensureAudioGraph(): void {
		if (typeof window === "undefined") return;
		if (!this.audioCtx) {
			const Ctor =
				window.AudioContext ||
				(window as unknown as { webkitAudioContext?: typeof AudioContext })
					.webkitAudioContext;
			if (!Ctor) return;
			this.audioCtx = new Ctor();
		}
		if (this.audioCtx.state === "suspended") {
			void this.audioCtx.resume();
		}
		if (!this.sourceCreated && this.audioCtx) {
			this.sourceCreated = true;
			const source = this.audioCtx.createMediaElementSource(this.audio);
			this.analyser = this.audioCtx.createAnalyser();
			this.analyser.fftSize = 128;
			this.analyser.smoothingTimeConstant = 0.78;
			source.connect(this.analyser);
			this.analyser.connect(this.audioCtx.destination);
		}
	}

	private async startPlayback(): Promise<void> {
		this.ensureAudioGraph();
		this.hasActivated = true;
		try {
			await this.audio.play();
			this.resumePending = false;
			this.saveSession();
		} catch {
			this.playing = false;
			this.emit("state");
		}
	}

	private emit(event: AlbumEvent): void {
		for (const cb of this.listeners[event]) {
			cb();
		}
	}

	on(event: AlbumEvent, cb: Listener): () => void {
		this.listeners[event].add(cb);
		return () => {
			this.listeners[event].delete(cb);
		};
	}

	get currentTrack(): Track {
		return this.tracks[this.index] ?? this.tracks[0];
	}

	play(i?: number): void {
		if (typeof i === "number" && i >= 0 && i < this.tracks.length) {
			const changed = i !== this.index;
			this.index = i;
			if (changed || !this.audio.src.endsWith(this.tracks[i].src)) {
				this.audio.src = this.tracks[i].src;
				this.audio.currentTime = 0;
				this.updateMediaSessionMetadata();
				this.emit("track");
				this.emit("time");
			}
		} else if (!this.audio.src && this.tracks.length > 0) {
			this.audio.src = this.tracks[this.index].src;
		}
		void this.startPlayback();
	}

	pause(): void {
		this.resumePending = false;
		this.audio.pause();
	}

	toggle(): void {
		if (this.playing) {
			this.pause();
		} else {
			this.play();
		}
	}

	next(): void {
		const nextIndex = (this.index + 1) % this.tracks.length;
		this.play(nextIndex);
	}

	prev(): void {
		if (this.audio.currentTime > 3) {
			this.audio.currentTime = 0;
			this.emit("time");
			return;
		}
		const prevIndex =
			(this.index - 1 + this.tracks.length) % this.tracks.length;
		this.play(prevIndex);
	}

	seek(t: number): void {
		const dur = this.getDuration();
		const clamped = Math.max(0, Math.min(dur > 0 ? dur : t, t));
		this.audio.currentTime = clamped;
		this.saveSession();
		this.emit("time");
	}

	setVolume(v: number): void {
		const clamped = Math.max(0, Math.min(1, v));
		this.volume = clamped;
		this.audio.volume = clamped;
		saveVolume(clamped);
		this.emit("state");
	}

	toggleLoop(): void {
		this.loop = this.loop === "all" ? "one" : "all";
		this.saveSession();
		this.emit("state");
	}

	getTime(): number {
		return Number.isFinite(this.audio.currentTime)
			? this.audio.currentTime
			: 0;
	}

	getDuration(): number {
		if (
			Number.isFinite(this.audio.duration) &&
			this.audio.duration > 0
		) {
			return this.audio.duration;
		}
		return this.currentTrack?.duration ?? 0;
	}

	getAnalyser(): AnalyserNode | null {
		return this.analyser;
	}

	playClickSfx(kind: "button" | "eject" = "button"): void {
		if (typeof window === "undefined") return;
		try {
			if (!this.audioCtx) {
				const Ctor =
					window.AudioContext ||
					(window as unknown as { webkitAudioContext?: typeof AudioContext })
						.webkitAudioContext;
				if (!Ctor) return;
				this.audioCtx = new Ctor();
			}
			if (this.audioCtx.state === "suspended") {
				void this.audioCtx.resume();
			}
			const ctx = this.audioCtx;
			const dur = kind === "eject" ? 0.028 : 0.015;
			const sampleCount = Math.floor(ctx.sampleRate * dur);
			const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
			const data = buf.getChannelData(0);
			for (let i = 0; i < sampleCount; i++) {
				const env = Math.pow(1 - i / sampleCount, kind === "eject" ? 2.2 : 3.0);
				data[i] = (Math.random() * 2 - 1) * env;
			}
			const src = ctx.createBufferSource();
			src.buffer = buf;

			const filter = ctx.createBiquadFilter();
			filter.type = "bandpass";
			filter.frequency.value = kind === "eject" ? 680 : 1850;
			filter.Q.value = kind === "eject" ? 2.2 : 3.2;

			const gain = ctx.createGain();
			gain.gain.value = 0.15;

			src.connect(filter);
			filter.connect(gain);
			gain.connect(ctx.destination);
			src.start();
		} catch {
			// ignore audio synthesis failures
		}
	}

	private updateMediaSessionMetadata(): void {
		if (typeof navigator === "undefined" || !("mediaSession" in navigator)) {
			return;
		}
		const track = this.currentTrack;
		if (!track) return;
		navigator.mediaSession.metadata = new MediaMetadata({
			title: track.title,
			artist: album.vocal,
			album: album.title,
			artwork: [
				{ src: album.coverSmall, sizes: "256x256", type: "image/webp" },
				{ src: album.cover, sizes: "1024x1024", type: "image/webp" },
			],
		});
	}

	private updateMediaSessionPlaybackState(): void {
		if (typeof navigator === "undefined" || !("mediaSession" in navigator)) {
			return;
		}
		navigator.mediaSession.playbackState = this.playing ? "playing" : "paused";
	}

	private setupMediaSessionHandlers(): void {
		if (typeof navigator === "undefined" || !("mediaSession" in navigator)) {
			return;
		}
		const ms = navigator.mediaSession;
		ms.setActionHandler("play", () => this.play());
		ms.setActionHandler("pause", () => this.pause());
		ms.setActionHandler("previoustrack", () => this.prev());
		ms.setActionHandler("nexttrack", () => this.next());
	}
}

export function getAlbumPlayer(): AlbumPlayerController {
	if (typeof window === "undefined") {
		throw new Error("getAlbumPlayer() must be called in the browser");
	}
	if (!window.__coldflameAlbum) {
		window.__coldflameAlbum = new AlbumPlayerController();
	}
	return window.__coldflameAlbum;
}

export function formatDuration(seconds: number): string {
	const total = Math.max(0, Math.floor(seconds));
	const m = Math.floor(total / 60)
		.toString()
		.padStart(2, "0");
	const s = (total % 60).toString().padStart(2, "0");
	return `${m}:${s}`;
}
