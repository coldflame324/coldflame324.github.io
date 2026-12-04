const SFX_MUTE_STORAGE_KEY = "coldflame-desk-sfx-muted";

class DeskSfxController {
	private ctx: AudioContext | null = null;
	private muted = false;

	constructor() {
		if (typeof window !== "undefined") {
			try {
				this.muted = localStorage.getItem(SFX_MUTE_STORAGE_KEY) === "1";
			} catch {
				this.muted = false;
			}
		}
	}

	isMuted(): boolean {
		return this.muted;
	}

	setMuted(val: boolean): void {
		this.muted = val;
		try {
			localStorage.setItem(SFX_MUTE_STORAGE_KEY, val ? "1" : "0");
		} catch {
			// ignore storage errors
		}
	}

	toggleMuted(): boolean {
		this.setMuted(!this.muted);
		return this.muted;
	}

	private getContext(): AudioContext | null {
		if (this.muted || typeof window === "undefined") return null;
		try {
			if (!this.ctx) {
				const Ctor =
					window.AudioContext ||
					(window as unknown as { webkitAudioContext?: typeof AudioContext })
						.webkitAudioContext;
				if (!Ctor) return null;
				this.ctx = new Ctor();
			}
			if (this.ctx.state === "suspended") {
				void this.ctx.resume();
			}
			return this.ctx;
		} catch {
			return null;
		}
	}

	private createNoiseBuffer(
		ctx: AudioContext,
		durationSec: number,
	): AudioBuffer {
		const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
		const buf = ctx.createBuffer(1, length, ctx.sampleRate);
		const data = buf.getChannelData(0);
		for (let i = 0; i < length; i++) {
			data[i] = Math.random() * 2 - 1;
		}
		return buf;
	}

	/** 14ms crisp tactile micro-switch click */
	playButton(): void {
		const ctx = this.getContext();
		if (!ctx) return;
		try {
			const now = ctx.currentTime;
			const dur = 0.014;
			const src = ctx.createBufferSource();
			src.buffer = this.createNoiseBuffer(ctx, dur);

			const filter = ctx.createBiquadFilter();
			filter.type = "bandpass";
			filter.frequency.setValueAtTime(1850, now);
			filter.Q.setValueAtTime(3.4, now);

			const gain = ctx.createGain();
			gain.gain.setValueAtTime(0.14, now);
			gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

			src.connect(filter);
			filter.connect(gain);
			gain.connect(ctx.destination);
			src.start(now);

			// Tiny body resonance ping
			const osc = ctx.createOscillator();
			const oGain = ctx.createGain();
			osc.type = "triangle";
			osc.frequency.setValueAtTime(1800, now);
			osc.frequency.exponentialRampToValueAtTime(420, now + 0.012);
			oGain.gain.setValueAtTime(0.05, now);
			oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.012);
			osc.connect(oGain);
			oGain.connect(ctx.destination);
			osc.start(now);
			osc.stop(now + 0.015);
		} catch {
			// ignore audio errors
		}
	}

	/** Damped acrylic lid latch + soft mechanical cushion */
	playLid(opening: boolean): void {
		const ctx = this.getContext();
		if (!ctx) return;
		try {
			const now = ctx.currentTime;
			// Latch click
			const clickSrc = ctx.createBufferSource();
			clickSrc.buffer = this.createNoiseBuffer(ctx, 0.032);
			const clickFilter = ctx.createBiquadFilter();
			clickFilter.type = "bandpass";
			clickFilter.frequency.setValueAtTime(opening ? 760 : 520, now);
			clickFilter.Q.setValueAtTime(2.5, now);

			const clickGain = ctx.createGain();
			clickGain.gain.setValueAtTime(0.13, now);
			clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
			clickSrc.connect(clickFilter);
			clickFilter.connect(clickGain);
			clickGain.connect(ctx.destination);
			clickSrc.start(now);

			// Soft air/damping puff
			const airDur = 0.09;
			const airSrc = ctx.createBufferSource();
			airSrc.buffer = this.createNoiseBuffer(ctx, airDur);
			const airFilter = ctx.createBiquadFilter();
			airFilter.type = "lowpass";
			airFilter.frequency.setValueAtTime(opening ? 900 : 420, now);
			airFilter.frequency.exponentialRampToValueAtTime(
				opening ? 1400 : 180,
				now + airDur,
			);

			const airGain = ctx.createGain();
			airGain.gain.setValueAtTime(0.001, now);
			airGain.gain.linearRampToValueAtTime(0.05, now + 0.015);
			airGain.gain.exponentialRampToValueAtTime(0.001, now + airDur);
			airSrc.connect(airFilter);
			airFilter.connect(airGain);
			airGain.connect(ctx.destination);
			airSrc.start(now);
		} catch {
			// ignore
		}
	}

	/** Subtle 0.42s servo spin-up + laser seek chirp when starting from pause */
	playDiscSpinUp(): void {
		const ctx = this.getContext();
		if (!ctx) return;
		try {
			const now = ctx.currentTime;
			const dur = 0.42;

			// Gentle motor spin-up hum
			const osc = ctx.createOscillator();
			osc.type = "sine";
			osc.frequency.setValueAtTime(110, now);
			osc.frequency.exponentialRampToValueAtTime(310, now + dur);

			const gain = ctx.createGain();
			gain.gain.setValueAtTime(0.001, now);
			gain.gain.linearRampToValueAtTime(0.045, now + 0.08);
			gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

			osc.connect(gain);
			gain.connect(ctx.destination);
			osc.start(now);
			osc.stop(now + dur + 0.02);

			// Subtle optical seek tick
			const tick = ctx.createOscillator();
			const tGain = ctx.createGain();
			tick.type = "sine";
			tick.frequency.setValueAtTime(2400, now + 0.06);
			tick.frequency.exponentialRampToValueAtTime(1400, now + 0.11);
			tGain.gain.setValueAtTime(0.022, now + 0.06);
			tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
			tick.connect(tGain);
			tGain.connect(ctx.destination);
			tick.start(now + 0.06);
			tick.stop(now + 0.13);
		} catch {
			// ignore
		}
	}

	/** Soft 0.22s paper page rustle for notebook */
	playPageFlip(): void {
		const ctx = this.getContext();
		if (!ctx) return;
		try {
			const now = ctx.currentTime;
			const dur = 0.22;
			const src = ctx.createBufferSource();
			src.buffer = this.createNoiseBuffer(ctx, dur);

			const filter = ctx.createBiquadFilter();
			filter.type = "bandpass";
			filter.frequency.setValueAtTime(950, now);
			filter.frequency.exponentialRampToValueAtTime(2600, now + 0.11);
			filter.frequency.exponentialRampToValueAtTime(750, now + dur);
			filter.Q.setValueAtTime(1.4, now);

			const gain = ctx.createGain();
			gain.gain.setValueAtTime(0.001, now);
			gain.gain.linearRampToValueAtTime(0.075, now + 0.045);
			gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

			src.connect(filter);
			filter.connect(gain);
			gain.connect(ctx.destination);
			src.start(now);
		} catch {
			// ignore
		}
	}

	/** Crisp glass clink + soft pentatonic harmonic chime */
	playCupChime(): void {
		const ctx = this.getContext();
		if (!ctx) return;
		try {
			const now = ctx.currentTime;
			const notes = [523.25, 659.25, 783.99, 1046.5];
			const root = notes[Math.floor(Math.random() * notes.length)];

			const osc1 = ctx.createOscillator();
			const osc2 = ctx.createOscillator();
			const gain = ctx.createGain();

			osc1.type = "sine";
			osc1.frequency.setValueAtTime(root, now);
			osc2.type = "sine";
			osc2.frequency.setValueAtTime(root * 2.01, now);

			gain.gain.setValueAtTime(0.001, now);
			gain.gain.linearRampToValueAtTime(0.075, now + 0.01);
			gain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);

			const g2 = ctx.createGain();
			g2.gain.setValueAtTime(0.28, now);

			osc1.connect(gain);
			osc2.connect(g2);
			g2.connect(gain);
			gain.connect(ctx.destination);

			osc1.start(now);
			osc2.start(now);
			osc1.stop(now + 0.75);
			osc2.stop(now + 0.75);
		} catch {
			// ignore
		}
	}

	/** Subtle low-pass air tick on camera focus/return */
	playFocusTick(): void {
		const ctx = this.getContext();
		if (!ctx) return;
		try {
			const now = ctx.currentTime;
			const dur = 0.045;
			const src = ctx.createBufferSource();
			src.buffer = this.createNoiseBuffer(ctx, dur);

			const filter = ctx.createBiquadFilter();
			filter.type = "lowpass";
			filter.frequency.setValueAtTime(640, now);

			const gain = ctx.createGain();
			gain.gain.setValueAtTime(0.035, now);
			gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

			src.connect(filter);
			filter.connect(gain);
			gain.connect(ctx.destination);
			src.start(now);
		} catch {
			// ignore
		}
	}
}

export const deskSfx = new DeskSfxController();
