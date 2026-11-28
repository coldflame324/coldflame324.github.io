import type {
	ExpressiveCodeConfig,
	GiscusConfig,
	LicenseConfig,
	NavBarConfig,
	ProfileConfig,
	SiteConfig,
	VisitorStatsConfig,
} from "./types/config";
import { LinkPreset } from "./types/config";

export const siteConfig: SiteConfig = {
	title: "篝火边，冷饮摊",
	subtitle: "寒火的个人博客",
	lang: "zh_CN", // Language code, e.g. 'en', 'zh_CN', 'ja', etc.
	themeColor: {
		hue: 265, // Default hue for the theme color, from 0 to 360. e.g. red: 0, teal: 200, cyan: 250, pink: 345
		fixed: false, // Hide the theme color picker for visitors
	},
	banner: {
		enable: true,
		src: "assets/images/banner.png", // Relative to the /src directory. Relative to the /public directory if it starts with '/'
		position: "center", // Equivalent to object-position, only supports 'top', 'center', 'bottom'. 'center' by default
		credit: {
			enable: false, // Display the credit text of the banner image
			text: "", // Credit text to be displayed
			url: "", // (Optional) URL link to the original artwork or artist's page
		},
	},
	toc: {
		enable: true, // Display the table of contents on the right side of the post
		depth: 2, // Maximum heading depth to show in the table, from 1 to 3
	},
	favicon: [
		{
			src: "/favicon/campfire-32.png", // Path of the favicon, relative to the /public directory
			sizes: "32x32", // (Optional) Size of the favicon, set only if you have favicons of different sizes
		},
		{
			src: "/favicon/campfire-180.png",
			sizes: "180x180",
		},
	],
};

export const navBarConfig: NavBarConfig = {
	links: [
		{
			name: "观山杯",
			url: "/",
			noSwup: true,
		},
		LinkPreset.Home,
		LinkPreset.Archive,
		{
			name: "友链",
			url: "/friends/", // Internal links should not include the base path, as it is automatically added
		},
		{
			name: "留言板",
			url: "/guestbook/",
		},
		LinkPreset.About,
		{
			name: "Bilibili",
			url: "https://space.bilibili.com/11726828",
			external: true, // Show an external link icon and will open in a new tab
		},
	],
};

export const profileConfig: ProfileConfig = {
	avatar: "assets/images/avatar.jpg", // Relative to the /src directory. Relative to the /public directory if it starts with '/'
	name: "寒火",
	bio: "在篝火边支了个冷饮摊，随便写点东西。",
	links: [
		{
			name: "Bilibili",
			icon: "fa6-brands:bilibili", // Visit https://icones.js.org/ for icon codes
			// You will need to install the corresponding icon set if it's not already included
			// `pnpm add @iconify-json/<icon-set-name>`
			url: "https://space.bilibili.com/11726828",
		},
		{
			name: "GitHub",
			icon: "fa6-brands:github",
			url: "https://github.com/coldflame324",
		},
	],
};

export const licenseConfig: LicenseConfig = {
	enable: true,
	name: "CC BY-NC-SA 4.0",
	url: "https://creativecommons.org/licenses/by-nc-sa/4.0/",
};

export const expressiveCodeConfig: ExpressiveCodeConfig = {
	// Note: Some styles (such as background color) are being overridden, see the astro.config.mjs file.
	// Please select a dark theme, as this blog theme currently only supports dark background color
	theme: "github-dark",
};

/**
 * Giscus 评论（基于 GitHub Discussions，无需服务器）。
 *
 * 两个评论区共用这一份配置：
 *   - 文章页：每篇文章按其路径（mapping: pathname）对应一个 discussion；
 *   - 留言板：/guestbook/ 页面，所有留言汇聚到 guestbook.term 指定的一个 discussion。
 *
 * 当前用仓库的 Announcements（公告）分类，已接好并开启。
 * 选公告格式是因为只有维护者能新建 discussion、访客只能评论回复，别人没法在仓库里手动开帖刷屏。
 *
 * 以后换仓库 / 换分类 / 重装时，按下面几步走，再改这里的 category、categoryId：
 *   1. 在仓库 Settings → General → Features 中勾选 Discussions；
 *   2. 在 https://github.com/apps/giscus 为新仓库安装 giscus App；
 *   3. 打开 https://giscus.app/zh-CN ，填入仓库名后按页面提示拿到 category 与 categoryId。
 *
 * repoId 已填好，无需修改。
 */
export const giscusConfig: GiscusConfig = {
	enable: true,
	repo: "coldflame324/coldflame324.github.io",
	repoId: "R_kgDOU0-fNg",
	category: "Announcements",
	categoryId: "DIC_kwDOU0-fNs4DGy5N",
	mapping: "pathname", // 每篇文章按其路径对应一个 discussion
	strict: false,
	reactionsEnabled: true,
	emitMetadata: false,
	inputPosition: "top",
	lang: "zh-CN",
	loading: "lazy",
	guestbook: {
		enable: true,
		term: "留言板", // 留言板的 discussion 标题。改了相当于换一个讨论：旧留言还在 GitHub 上，但留言板不再显示它们
	},
};

/**
 * 侧栏访客统计（访客数 / 访问量）。
 *
 * 博客是纯静态部署在 GitHub Pages 上的，没有自己的后端，所以计数只能借第三方服务。
 * 这里接的是 Vercount（https://vercount.one/）——不蒜子停止维护后的替代品：
 * 免注册、免 API key，一次 POST 就把数字带回来，所以不用往页面里塞第三方 <script>，
 * 少一个外部脚本也就少一份拖慢首屏的风险（和 KaTeX 那次的思路一致）。
 *
 * 计数按 host 聚合：coldflame324.github.io 全站累加，正好是站级的「访客数 / 访问量」。
 * 去重靠 cookie，所以同一个人换页只算一个新访客，但每页都会让访问量 +1。
 *
 * 换服务：改下面的 apiUrl，再把 VisitorStats.astro 里取的字段（site_uv / site_pv）跟着改。
 * 关掉板块：enable 置 false，卡片就不渲染了，计数器脚本也随之变成空转。
 */
export const visitorStatsConfig: VisitorStatsConfig = {
	enable: true,
	apiUrl: "https://events.vercount.one/api/v2/log",
};
