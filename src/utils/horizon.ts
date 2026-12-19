class HorizonPrint extends HTMLElement {
	connectedCallback() {
		const button = this.querySelector("button")!;
		const time = new Date();
		const hour = time.getHours() + time.getMinutes() / 60;
		const base = 16 * Math.cos(hour * Math.PI / 12);
		const style = button.style;
		style.setProperty("--altitude", base + "px");
		style.setProperty("--drift", (hour - 12) * 4 + "px");
		const motion = matchMedia("(prefers-reduced-motion: no-preference)");
		button.onpointermove = e => {
			if (!motion.matches || e.pointerType !== "mouse") return;
			const box = button.getBoundingClientRect();
			style.setProperty("--dx", ((e.clientX - box.left) / box.width - .5) * 26 + "px");
			style.setProperty("--dy", ((e.clientY - box.top) / box.height - .5) * 18 + "px");
		};
		button.onpointerleave = () => {
			style.removeProperty("--dx");
			style.removeProperty("--dy");
		};
		button.onclick = () => {
			const range = (n: number) => (Math.random() * 2 - 1) * n;
			style.setProperty("--drift", range(96) + "px");
			style.setProperty("--altitude", (base + range(28)) + "px");
			style.setProperty("--tilt", range(12) + "deg");
			style.setProperty("--angle", range(7) + "deg");
			style.setProperty("--zoom", String(.7 + Math.random() * .36));
		};
	}
}
if (!customElements.get("horizon-print")) customElements.define("horizon-print", HorizonPrint);
