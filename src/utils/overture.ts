import { createEclipse } from "./eclipse";

export function playOverture(stage: HTMLDialogElement) {
	const canvas = stage.querySelector("canvas");
	const ctx = canvas?.getContext("2d", { alpha: false });
	const meter = stage.querySelector<HTMLElement>(".meter");
	const pause = stage.querySelector<HTMLButtonElement>(".pause");
	const clock = stage.querySelector<HTMLElement>(".remaining");
	if (!canvas || !ctx || !meter || !pause || !clock) return stage.close();

	const scene = createEclipse(canvas, ctx);
	const reduced = matchMedia("(prefers-reduced-motion: reduce)");
	const manual = stage.hasAttribute("data-replay");
	const events = new AbortController();
	const { signal } = events;
	const duration = 6;
	let elapsed = reduced.matches ? 2 : 0;
	let frame = 0;
	let last = performance.now();
	let leaving = 0;
	let paused = false;
	let x = 0;
	let y = 0;
	let targetX = 0;
	let targetY = 0;

	function close() {
		if (stage.open) stage.close();
	}

	function enter() {
		if (reduced.matches || paused) return close();
		if (leaving) return;
		leaving = performance.now();
		stage.dataset.leaving = "";
		setTimeout(close, 540);
	}

	const render = (now: number) => {
		const dt = Math.max(0, (now - last) / 1000);
		last = now;
		elapsed += dt;
		if (!manual) {
			const left = Math.max(0, Math.ceil(duration - elapsed));
			const label = `${left}s`;
			if (clock.textContent !== label) clock.textContent = label;
			meter.style.transform = `scaleX(${Math.min(1, elapsed / duration)})`;
			if (left === 0) enter();
		}
		const follow = 1 - Math.exp(-dt * 6);
		x += (targetX - x) * follow;
		y += (targetY - y) * follow;
		const acceleration = leaving ? Math.min(1, (now - leaving) / 520) ** 2 : 0;
		scene.draw(elapsed, x, y, acceleration);
		if (stage.open && !reduced.matches && !paused)
			frame = requestAnimationFrame(render);
	};

	document.addEventListener(
		"visibilitychange",
		() => {
			last = performance.now();
		},
		{ signal },
	);
	stage.addEventListener(
		"close",
		() => {
			events.abort();
			cancelAnimationFrame(frame);
			canvas.width = canvas.height = 0;
		},
		{ once: true },
	);
	stage.addEventListener(
		"submit",
		(e) => {
			e.preventDefault();
			enter();
		},
		{ signal },
	);
	stage.addEventListener(
		"keydown",
		(e) => {
			// Keep the site's search and theme shortcuts behind the modal.
			e.stopPropagation();
			if (e.key === "ArrowDown" || e.key === "PageDown") enter();
		},
		{ signal },
	);
	stage.addEventListener(
		"wheel",
		(e) => {
			if (!e.ctrlKey && e.deltaY > 5) enter();
		},
		{ passive: true, signal },
	);
	let startY = 0;
	stage.addEventListener(
		"pointerdown",
		(e) => {
			startY = e.clientY;
		},
		{ signal },
	);
	stage.addEventListener(
		"pointermove",
		(e) => {
			if (paused || reduced.matches) return;
			if (e.pointerType === "touch" && startY - e.clientY > 48) enter();
			targetX = (2 * e.clientX) / canvas.clientWidth - 1;
			targetY = (2 * e.clientY) / canvas.clientHeight - 1;
		},
		{ signal },
	);
	pause.hidden = reduced.matches;
	pause.addEventListener(
		"click",
		() => {
			if (leaving) return;
			paused = !paused;
			stage.toggleAttribute("data-paused", paused);
			pause.setAttribute("aria-label", paused ? "继续播放" : "暂停开场");
			cancelAnimationFrame(frame);
			if (!paused) {
				last = performance.now();
				frame = requestAnimationFrame(render);
			}
		},
		{ signal },
	);
	window.addEventListener(
		"resize",
		() => {
			scene.resize();
			scene.draw(elapsed, x, y, 0);
		},
		{ signal },
	);
	window.addEventListener("pagehide", close, { signal });
	reduced.addEventListener("change", close, { signal });
	render(last);
	stage.dataset.ready = "";
}
