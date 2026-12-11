const COLD_CATEGORIES = new Set(["论文", "技术", "游戏笔记"]);
const HEAT_CATEGORIES = new Set(["读书笔记", "随笔"]);

/**
 * Resolve thermodynamic polarity ("cold" | "heat") consistently across
 * homepage cards, article detail pages, archive timeline, and generative SVG art.
 */
export function getCategoryPolarity(
	category?: string | null,
): "cold" | "heat" {
	const cat = (category || "").trim();
	if (COLD_CATEGORIES.has(cat)) return "cold";
	if (HEAT_CATEGORIES.has(cat)) return "heat";
	if (!cat) return "heat";
	let hash = 0;
	for (let i = 0; i < cat.length; i++) {
		hash = (hash * 31 + cat.charCodeAt(i)) | 0;
	}
	return Math.abs(hash) % 2 === 0 ? "cold" : "heat";
}

export function getCategoryPolarityColor(category?: string | null): string {
	return getCategoryPolarity(category) === "cold"
		? "var(--cold)"
		: "var(--heat)";
}
