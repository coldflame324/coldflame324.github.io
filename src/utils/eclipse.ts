const tau = 2 * Math.PI;
const ink = "#090a10";
const paper = "#f8f4e7";
const red = "#ff4629";
const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** All geometry is projected into CSS pixels. Cap the backing store on high-DPI screens. */
export function createEclipse(
	canvas: HTMLCanvasElement,
	ctx: CanvasRenderingContext2D,
) {
	let width = 0;
	let height = 0;
	const stars = Array.from({ length: 190 }, (_, i) => ({
		x: (i * 0.61803399) % 1,
		y: (i * i * 0.41421356) % 1,
	}));

	function resize() {
		width = canvas.clientWidth;
		height = canvas.clientHeight;
		const scale = Math.min(
			devicePixelRatio,
			2,
			Math.sqrt(2600000 / (width * height)),
		);
		canvas.width = Math.round(width * scale);
		canvas.height = Math.round(height * scale);
		ctx.setTransform(scale, 0, 0, scale, 0, 0);
	}

	function sky(
		time: number,
		x: number,
		y: number,
		radius: number,
		phase: number,
	) {
		ctx.fillStyle = paper;
		for (const [i, star] of stars.entries()) {
			ctx.globalAlpha = 0.5 + 0.3 * Math.sin(time * 1.3 + i);
			const size = i % 8 ? 1 : 2;
			ctx.fillRect(
				width * star.x + phase * (i % 19),
				height * star.y * 0.65,
				size,
				size,
			);
		}
		ctx.globalAlpha = 1;
		ctx.save();
		ctx.translate(x, y);
		ctx.scale(radius, radius);
		ctx.lineWidth = 1 / radius;
		const glow = ctx.createRadialGradient(0, 0, 0.88, 0, 0, 1.85);
		glow.addColorStop(0, "#fa321e33");
		glow.addColorStop(1, "#fa321e00");
		ctx.fillStyle = glow;
		ctx.fillRect(-2, -2, 4, 4);

		// The inclined orbit passes behind the sun on its upper half.
		const tilt = -0.35 + phase * 0.28;
		function orbit(start: number) {
			ctx.beginPath();
			ctx.ellipse(0, 0, 1.62, 0.32, tilt, start, start + Math.PI);
			ctx.strokeStyle = "#f8f4e7ac";
			ctx.stroke();
		}
		orbit(Math.PI);
		ctx.strokeStyle = "#f8f4e75c";
		ctx.beginPath();
		ctx.arc(0, 0, 1.12, 0, tau);
		ctx.moveTo(0, -1.75);
		ctx.lineTo(0, 1.5);
		ctx.stroke();
		ctx.beginPath();
		for (let i = 0; i < 120; i++) {
			const a = (tau * i) / 120;
			const r = i % 5 ? 1.17 : 1.215;
			ctx.moveTo(Math.cos(a) * 1.15, Math.sin(a) * 1.15);
			ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
		}
		ctx.stroke();

		ctx.save();
		ctx.beginPath();
		ctx.arc(0, 0, 1, 0, tau);
		ctx.clip();
		ctx.fillStyle = red;
		ctx.fillRect(-1, -1, 2, 2);
		ctx.fillStyle = ink;
		ctx.beginPath();
		ctx.arc(1.68 - phase * 1.42, -0.18, 0.96, 0, tau);
		ctx.fill();
		for (let i = 0; i < 14; i++) {
			ctx.fillRect(-1, 0.035 + i * 0.071, 2, 0.005 + i * 0.004);
		}
		ctx.restore();
		ctx.strokeStyle = "#ff6c4380";
		ctx.beginPath();
		ctx.arc(0, 0, 1, 0, tau);
		ctx.stroke();
		orbit(0);
		ctx.rotate(tilt);
		const angle = time * 0.82 + phase * 1.45 + 1.15;
		ctx.fillStyle = paper;
		ctx.beginPath();
		ctx.arc(1.62 * Math.cos(angle), 0.32 * Math.sin(angle), 0.043, 0, tau);
		ctx.fill();
		ctx.restore();
	}

	// Move the camera through a fixed height field. Paint from the vanishing
	// point forward so each fold hides the grid on the far side of its ridge.
	function terrain(
		time: number,
		horizon: number,
		camera: number,
		advance: number,
	) {
		const cols = width < 650 ? 38 : 70;
		const depthStep = 0.145;
		const offset = advance % depthStep;
		const half = width / 2;
		const amplitude = Math.min(height, width * 0.85);
		const previous = new Float32Array(cols * 2 + 1);
		let prevScale = 0;
		for (let row = 57; row >= 0; row--) {
			const z = 0.37 + row * depthStep - offset;
			const world = z + advance;
			const scale = half / z;
			const frequency = Math.sin(world * 2.1);
			const brightness = Math.min(1, 1.5 / z);
			const edge = Math.min(cols, Math.ceil(((z + 0.25) * cols) / 9));
			const start = half + ((-edge * 9) / cols - camera) * scale;
			const step = (scale * 9) / cols;
			ctx.beginPath();
			ctx.moveTo(start, height + 2);
			for (let j = -edge; j <= edge; j++) {
				const x = (j * 9) / cols;
				const ridge = clamp((Math.abs(x) - 0.25) * 0.84);
				const peaks =
					0.46 +
					0.16 * Math.sin(x * 3.6 + world * 1.4) +
					0.09 * Math.cos(x * 6.3 - world * 2.9) +
					0.065 * frequency +
					0.028 * Math.sin(x * 14 + world * 7.1);
				const y = horizon + (height * 0.56 - amplitude * peaks * ridge) / z;
				const screenX = start + (j + edge) * step;
				ctx.lineTo(screenX, y);
				if (prevScale) {
					ctx.lineTo(half + (x - camera) * prevScale, previous[j + cols]);
					ctx.lineTo(screenX, y);
				}
				previous[j + cols] = y;
			}
			ctx.lineTo(width + 4, height + 2);
			ctx.fillStyle = ink;
			ctx.fill();
			const scan = clamp(1 - Math.abs(z - (7.4 - ((time * 1.6) % 7))) * 3);
			ctx.strokeStyle = `rgba(${36 + scan * 98},${85 + scan * 121},255,${0.36 + brightness * 0.58})`;
			ctx.lineWidth = 0.85 + scan * 0.6;
			ctx.stroke();
			prevScale = scale;
		}
	}

	function draw(
		time: number,
		pointerX: number,
		pointerY: number,
		exit: number,
	) {
		const portrait = width <= height;
		const rise = 1 - (1 - clamp(time / 1.25)) ** 3;
		const horizon = height * ((portrait ? 0.56 : 0.515) + pointerY * 0.023);
		const r = Math.min(
			width * (portrait ? 0.246 : 0.123),
			height * (portrait ? 0.148 : 0.207),
		);
		const x = width * 0.5 + pointerX * r * 0.106;
		const y =
			height * (portrait ? 0.47 : 0.42) +
			r * ((1 - rise) * 1.36 + pointerY * 0.08);
		ctx.fillStyle = ink;
		ctx.fillRect(0, 0, width, height);
		const phase = pointerX + 0.22 * Math.sin(time * 1.22 - 0.8) + (1 - rise);
		sky(time, x, y, r * (1 + exit * 2.5), phase);
		terrain(
			time,
			horizon,
			pointerX * 0.19,
			time * 0.58 + rise * 1.4 + exit * 3,
		);
		const shade = ctx.createLinearGradient(0, horizon, 0, height);
		shade.addColorStop(0, "#090a1000");
		shade.addColorStop(0.75, "#090a1044");
		shade.addColorStop(1, "#090a10e6");
		ctx.fillStyle = shade;
		ctx.fillRect(0, horizon, width, height - horizon);
	}
	resize();
	return { resize, draw };
}
