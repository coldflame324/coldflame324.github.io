// Rasterize only our local vector cover. Resolve the theme before leaving the page.
export async function downloadPrint(preview: HTMLElement) {
	const heading = preview.querySelector("h2")!;
	const title = heading.textContent!.trim();
	const headline = heading.querySelector("[data-headline]")?.textContent || title;
	const subtitle = heading.querySelector("[data-subtitle]")?.textContent;
	const art = preview.querySelector("svg")!.cloneNode(true) as SVGSVGElement;
	const palette = getComputedStyle(preview);
	const color = (key: string) => palette.getPropertyValue(key).trim();
	art.setAttribute("width", "1200");
	art.setAttribute("height", "650");
	const xml = new XMLSerializer().serializeToString(art)
		.replace(/var\((--[\w-]+)\)/g, (_, key) => color(key));
	const image = new Image();
	image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
	const face = '900 72px "Noto Sans SC", sans-serif';
	const subFace = '600 48px "Noto Sans SC", sans-serif';
	await Promise.all([
		image.decode(),
		document.fonts.load(face, headline),
		subtitle && document.fonts.load(subFace, subtitle),
	]);
	const canvas = document.createElement("canvas");
	const ctx = canvas.getContext("2d")!;
	const lines: { text: string; font: string }[] = [];
	function typeset(text: string, font: string) {
		ctx.font = font;
		let line = "";
		for (const char of text) {
			if (ctx.measureText(line + char).width > 1030 && !/[，。！？》）]/.test(char)) {
				const carry = line.match(/[《（]$/)?.[0] || "";
				lines.push({ text: line.slice(0, line.length - carry.length), font });
				line = carry;
			}
			line += char;
		}
		lines.push({ text: line, font });
	}
	typeset(headline, face);
	if (subtitle) typeset(subtitle, subFace);
	canvas.width = 1200;
	canvas.height = 1070 + lines.length * 100;
	ctx.fillStyle = color("--bg-surface");
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	ctx.fillStyle = color("--ink-primary");
	ctx.font = 'bold 30px monospace';
	ctx.fillText("COLDFLAME   /   " + preview.dataset.preview, 72, 85);
	ctx.textAlign = "right";
	ctx.fillText(preview.querySelector(".plate span:last-child")!.textContent!, 1128, 85);
	ctx.textAlign = "left";
	ctx.drawImage(image, 0, 140);
	ctx.fillRect(0, 137, 1200, 3);
	ctx.fillRect(0, 790, 1200, 3);
	lines.forEach(({ text, font }, i) => {
		ctx.font = font;
		ctx.fillText(text, 70, 922 + 100*i, 1056);
	});
	ctx.fillRect(72, canvas.height - 128, 1056, 2);
	ctx.font = "bold 30px sans-serif";
	ctx.fillText("篝火边，冷饮摊", 72, canvas.height - 56);
	ctx.font = "26px monospace";
	ctx.textAlign = "right";
	ctx.fillText(location.host, 1128, canvas.height - 56);
	const link = document.createElement("a");
	link.download = title + ".png";
	link.href = canvas.toDataURL("image/png");
	link.click();
}
