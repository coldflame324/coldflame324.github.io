export interface ParticleEngine {
	setRms: (rms: number, playing: boolean) => void;
	burst: (clientX: number, clientY: number) => void;
	destroy: () => void;
}

interface DustParticle {
	x: number;
	y: number;
	vx: number;
	vy: number;
	size: number;
	alpha: number;
	phase: number;
	isMint: boolean;
}

interface BurstParticle {
	x: number;
	y: number;
	vx: number;
	vy: number;
	size: number;
	age: number;
	life: number;
}

interface Ripple {
	x: number;
	y: number;
	age: number;
	life: number;
	maxR: number;
}

export function createLandingParticles(
	canvas: HTMLCanvasElement,
): ParticleEngine {
	const ctx = canvas.getContext("2d");
	const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
	if (!ctx || reduced) {
		return {
			setRms() {},
			burst() {},
			destroy() {},
		};
	}

	let width = window.innerWidth;
	let height = window.innerHeight;
	let dpr = Math.min(window.devicePixelRatio || 1, 2);

	const resize = () => {
		width = window.innerWidth;
		height = window.innerHeight;
		dpr = Math.min(window.devicePixelRatio || 1, 2);
		canvas.width = Math.floor(width * dpr);
		canvas.height = Math.floor(height * dpr);
		canvas.style.width = `${width}px`;
		canvas.style.height = `${height}px`;
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	};
	resize();
	window.addEventListener("resize", resize);

	const dust: DustParticle[] = [];
	const COUNT = 72;
	for (let i = 0; i < COUNT; i++) {
		dust.push({
			x: Math.random() * width,
			y: Math.random() * height,
			vx: (Math.random() - 0.5) * 14,
			vy: -(10 + Math.random() * 20),
			size: 1.2 + Math.random() * 2.4,
			alpha: 0.15 + Math.random() * 0.45,
			phase: Math.random() * Math.PI * 2,
			isMint: i % 3 === 0,
		});
	}

	const bursts: BurstParticle[] = [];
	const ripples: Ripple[] = [];

	let rms = 0;
	let playing = false;
	let destroyed = false;
	let rafId = 0;
	let last = performance.now();

	const tick = (now: number) => {
		if (destroyed) return;
		rafId = requestAnimationFrame(tick);
		if (document.hidden) {
			last = now;
			return;
		}
		const dt = Math.min((now - last) / 1000, 0.05);
		last = now;

		ctx.clearRect(0, 0, width, height);

		const speedBoost = playing ? 1 + rms * 1.6 : 1;
		const alphaBoost = playing ? 1 + rms * 0.45 : 1;

		for (const p of dust) {
			p.phase += dt * 1.4;
			p.x += (p.vx + Math.sin(p.phase) * 10) * dt * speedBoost;
			p.y += p.vy * dt * speedBoost;

			if (p.y < -12) {
				p.y = height + 12;
				p.x = Math.random() * width;
			}
			if (p.x < -12) p.x = width + 12;
			if (p.x > width + 12) p.x = -12;

			const a = Math.min(0.85, p.alpha * alphaBoost);
			ctx.fillStyle = p.isMint
				? `rgba(159, 242, 200, ${a.toFixed(3)})`
				: `rgba(237, 241, 234, ${a.toFixed(3)})`;
			ctx.beginPath();
			ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
			ctx.fill();
		}

		for (let i = bursts.length - 1; i >= 0; i--) {
			const b = bursts[i];
			b.age += dt;
			if (b.age >= b.life) {
				bursts.splice(i, 1);
				continue;
			}
			b.x += b.vx * dt;
			b.y += b.vy * dt;
			b.vx *= 0.96;
			b.vy *= 0.96;
			const a = (1 - b.age / b.life) * 0.85;
			ctx.fillStyle = `rgba(159, 242, 200, ${a.toFixed(3)})`;
			ctx.beginPath();
			ctx.arc(b.x, b.y, b.size, 0, Math.PI * 2);
			ctx.fill();
		}

		for (let i = ripples.length - 1; i >= 0; i--) {
			const r = ripples[i];
			r.age += dt;
			if (r.age >= r.life) {
				ripples.splice(i, 1);
				continue;
			}
			const t = r.age / r.life;
			const radius = 8 + t * r.maxR;
			const a = (1 - t) * 0.55;
			ctx.strokeStyle = `rgba(95, 163, 131, ${a.toFixed(3)})`;
			ctx.lineWidth = 1.5;
			ctx.beginPath();
			ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
			ctx.stroke();
		}
	};

	rafId = requestAnimationFrame(tick);

	return {
		setRms(nextRms: number, nextPlaying: boolean) {
			rms = nextRms;
			playing = nextPlaying;
		},
		burst(clientX: number, clientY: number) {
			const count = 18;
			for (let i = 0; i < count; i++) {
				const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
				const spd = 65 + Math.random() * 115;
				bursts.push({
					x: clientX,
					y: clientY,
					vx: Math.cos(angle) * spd,
					vy: Math.sin(angle) * spd,
					size: 1.8 + Math.random() * 2.4,
					age: 0,
					life: 0.75 + Math.random() * 0.35,
				});
			}
			ripples.push({
				x: clientX,
				y: clientY,
				age: 0,
				life: 0.75,
				maxR: 72,
			});
		},
		destroy() {
			destroyed = true;
			cancelAnimationFrame(rafId);
			window.removeEventListener("resize", resize);
		},
	};
}
