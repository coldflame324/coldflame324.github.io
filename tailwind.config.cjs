/** @type {import('tailwindcss').Config} */
const defaultTheme = require("tailwindcss/defaultTheme");
module.exports = {
	content: ["./src/**/*.{astro,html,js,jsx,md,mdx,svelte,ts,tsx,vue,mjs}"],
	darkMode: "class",
	theme: {
		extend: {
			fontFamily: {
				display: [
					"'Noto Sans SC'",
					"PingFang SC",
					"Hiragino Sans GB",
					"Microsoft YaHei",
					"sans-serif",
				],
				sans: [
					"PingFang SC",
					"Hiragino Sans GB",
					"Noto Sans CJK SC",
					"Source Han Sans SC",
					"Microsoft YaHei",
					"WenQuanYi Micro Hei",
					...defaultTheme.fontFamily.sans,
				],
				mono: [
					"'JetBrains Mono Variable'",
					"ui-monospace",
					"SFMono-Regular",
					"Menlo",
					"Monaco",
					"Consolas",
					"monospace",
				],
			},
		},
	},
	plugins: [require("@tailwindcss/typography")],
};
