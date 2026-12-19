class ArchiveIndex extends HTMLElement {
	connectedCallback() {
		const rows = Array.from(this.querySelectorAll<HTMLAnchorElement>("[data-archive-row]"));
		const previews = this.querySelectorAll<HTMLElement>("[data-preview]");
		const show = (row: HTMLElement) => {
			for (const el of previews) el.hidden = el.dataset.preview !== row.dataset.archiveRow;
			for (const el of rows) el.toggleAttribute("data-selected", el === row);
		};
		for (const row of rows) {
			row.onpointerenter = row.onfocus = () => show(row);
		}
		const shuffle = this.querySelector<HTMLButtonElement>("#shuffle")!;
		shuffle.onclick = () => {
			const eligible = rows.filter(r => !r.hidden);
			eligible[Math.floor(Math.random()*eligible.length)]?.click();
		};
		const save = this.querySelector<HTMLButtonElement>("#save-print")!;
		save.onclick = async () => {
			const preview = this.querySelector<HTMLElement>("[data-preview]:not([hidden])");
			if (!preview) return;
			save.disabled = true;
			try {
				const { downloadPrint } = await import("./print");
				await downloadPrint(preview);
				save.textContent = "下载海报 ↓";
			} catch {
				save.textContent = "下载失败，点击重试";
			} finally {
				save.disabled = false;
			}
		};

		const params = new URLSearchParams(location.search);
		const cat = params.has("uncategorized") ? "未分类" : params.get("category");
		const tag = params.get("tag");
		const year = params.get("year");
		for (const row of rows) {
			row.hidden = Boolean((cat && row.dataset.category !== cat) ||
				(tag && !row.dataset.tags?.split("|").includes(tag)) ||
				(year && row.closest<HTMLElement>("[data-year-group]")?.dataset.yearGroup !== year));
		}
		for (const group of this.querySelectorAll<HTMLElement>("[data-year-group]")) {
			const count = group.querySelectorAll("[data-archive-row]:not([hidden])").length;
			group.hidden = !count;
			group.querySelector("[data-year-count]")!.textContent = count + " 篇";
		}
		const visible = rows.filter(row => !row.hidden);
		this.querySelector<HTMLElement>("#archive-empty")!.hidden = !!visible.length;
		this.querySelector("aside")!.hidden = !visible.length;
		shuffle.disabled = !visible.length;
		if (visible.length) show(visible[0]);
		const cycle = this.querySelector<HTMLButtonElement>("#cycle-print")!;
		cycle.hidden = visible.length < 2;
		cycle.onclick = () => {
			const current = visible.findIndex(row => row.hasAttribute("data-selected"));
			show(visible[(current + 1) % visible.length]);
		};
		const label = [cat,tag && "#" + tag,year].filter(Boolean).join(" / ");
		this.querySelector("#archive-status-label")!.textContent = (label ? label + " · " : "共 ") + visible.length + " 篇";
		this.querySelector<HTMLDetailsElement>("#topics")!.open = !!(tag || year);
		for (const link of this.querySelectorAll<HTMLAnchorElement>(".filters a")) {
			const data = link.dataset;
			if (data.filterCategory === cat || data.filterTag === tag || data.filterYear === year ||
				(!label && link.hasAttribute("data-filter-reset"))) link.setAttribute("aria-current","true");
			else link.removeAttribute("aria-current");
		}
	}
}
if (!customElements.get("archive-index")) customElements.define("archive-index",ArchiveIndex);
