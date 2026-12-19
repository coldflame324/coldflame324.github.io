export function setupReadingMode(article: HTMLElement, signal: AbortSignal) {
	const edition = article.closest<HTMLElement>(".edition")!;
	const focus = edition.querySelector<HTMLButtonElement>("#focus-mode")!;
	const type = edition.querySelector<HTMLButtonElement>("#type-mode")!;
	const resume = edition.querySelector<HTMLButtonElement>("#resume")!;
	const key = "reading-position:" + location.pathname;
	const blocks = Array.from(article.querySelectorAll<HTMLElement>("h2,h3,p,pre,li"));
	const options = { signal };
	const readingLine = () => edition.classList.contains("focused") ? 60 : matchMedia("(max-width: 1023px)").matches ? 145 : 106;
	const position = () => {
		const top = readingLine();
		// Binary search for the last paragraph starting above the reading line.
		let start = 0, end = blocks.length;
		while (start < end) {
			const mid = (start + end) >> 1;
			if (blocks[mid].getBoundingClientRect().top <= top) start = mid + 1;
			else end = mid;
		}
		const index = Math.max(0, start - 1);
		const rect = blocks[index]?.getBoundingClientRect();
		const fraction = rect ? Math.min(1, Math.max(0, (top - rect.top) / Math.max(rect.height, 1))) : 0;
		return { index, fraction };
	};

	const jump = (index: number, fraction: number) => {
		const rect = blocks[index]?.getBoundingClientRect();
		if (!rect) return;
		const top = readingLine();
		window.scrollBy({ top: rect.top + fraction * rect.height - top, behavior: "instant" });
	};

	function keepPosition(change: () => void) {
		const anchor = position();
		const reading = article.getBoundingClientRect().top < readingLine();
		change();
		if (reading) jump(anchor.index, anchor.fraction);
	}

	function setFont(serif: boolean) {
		edition.classList.toggle("serif", serif);
		type.setAttribute("aria-pressed", String(serif));
		type.textContent = serif ? "黑体" : "宋体";
		type.title = "切换至" + type.textContent;
	}
	try { setFont(localStorage.getItem("reader-font") === "serif"); } catch { setFont(false); }
	type.addEventListener("click", () => {
		const serif = !edition.classList.contains("serif");
		keepPosition(() => setFont(serif));
		try { localStorage.setItem("reader-font", serif ? "serif" : "sans"); } catch {}
	}, options);

	const toggle = () => {
		keepPosition(() => {
			const on = edition.classList.toggle("focused");
			focus.textContent = on ? "退出专注" : "专注";
			focus.setAttribute("aria-pressed", String(on));
		});
	};
	focus.addEventListener("click", toggle, options);
	document.addEventListener("keydown", e => {
		if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || e.isComposing || e.defaultPrevented) return;
		if ((e.target as HTMLElement)?.closest("input,textarea,select,[contenteditable]") ||
			document.querySelector('[role="dialog"], .pswp--open')) return;
		if (e.key.toLowerCase() === "f" || (e.key === "Escape" && edition.classList.contains("focused"))) {
			e.preventDefault();
			toggle();
		}
	}, options);

	try {
		const saved = JSON.parse(localStorage.getItem(key) || "null");
		if (saved && blocks[saved.index] && Number.isFinite(saved.fraction) && !location.hash) {
			resume.hidden = false;
			resume.textContent = "继续阅读 · " + saved.percent + "% →";
			resume.addEventListener("click", () => {
				resume.hidden = true;
				jump(saved.index, saved.fraction);
			}, options);
		}
	} catch { /* The reader also works with storage disabled. */ }

	let timer = 0;
	const save = () => {
		if (!article.isConnected) return;
		const rect = article.getBoundingClientRect();
		const top = readingLine();
		const percent = Math.floor(100 * (top - rect.top) / Math.max(1, rect.height - innerHeight + top));
		if (percent < 2) return;
		try {
			if (percent >= 100) localStorage.removeItem(key);
			else localStorage.setItem(key, JSON.stringify({ ...position(), percent }));
		} catch {}
	};
	window.addEventListener("scroll", () => {
		clearTimeout(timer);
		timer = window.setTimeout(save, 240);
	}, { signal, passive: true });
	window.addEventListener("pagehide", save, options);
	signal.addEventListener("abort", () => clearTimeout(timer), {once:true});
}
