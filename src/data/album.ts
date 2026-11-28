export interface Track {
	no: number;
	title: string;
	slug: string;
	src: string;
	duration: number;
	lyrics: string;
}

export interface Album {
	id: string;
	title: string;
	artist: string;
	vocal: string;
	cover: string;
	coverSmall: string;
	disc: string;
	tracks: Track[];
}

export const album: Album = {
	id: "guanshanbei",
	title: "观山杯",
	artist: "寒火",
	vocal: "诗岸",
	cover: "/album/guanshanbei/cover.webp",
	coverSmall: "/album/guanshanbei/cover-256.webp",
	disc: "/album/guanshanbei/disc.webp",
	tracks: [
		{
			no: 1,
			title: "观山杯",
			slug: "guanshanbei",
			src: "/album/guanshanbei/01-guanshanbei.m4a",
			duration: 192,
			lyrics: `困乏 在阳光下
懒得回答

咖啡 可乐 或柠檬茶
色彩变化

倾倒在一盏小小的
玻璃造就的山的景观
等待被解答

山
是山的影子
狗
懒得进化
夏天
人的酶很固执
灵魂的酶像荷花

观山杯  观我心
观山杯  观我泪`,
		},
		{
			no: 2,
			title: "忠山",
			slug: "zhongshan",
			src: "/album/guanshanbei/02-zhongshan.m4a",
			duration: 144,
			lyrics: `在拥挤的窗外  同学和松鼠都不等待
一个人的伤怀  春夏和秋冬都不等待
观山杯  观山杯  观伤悲
忠山我有一年不回
观山杯  观山杯  观伤悲
四载的风一去不回

它送我出小巷
它留我旧衣裳
它埋我旧时伤
我送我的旧时光
会在哪 会在哪`,
		},
		{
			no: 3,
			title: "不高山",
			slug: "bugaoshan",
			src: "/album/guanshanbei/03-bugaoshan.m4a",
			duration: 240,
			lyrics: `四载的风抖落 我临行江安
七月等八月等 九月盼前程
射向我生活与时间的
那颗子弹  它来自武汉

不高的山  如此难攀
不高的山  如此难攀
古代汉语  高高的山
现代汉语  如此难攀

用湖底的淤泥
堆成的不高的山
会长出灵魂的荷花

环形大道下  戴上耳机
不高的山不会挡晚霞
在 不高山拍 黑泽明 罗生门
在 不高山下 世界悲 躺球门
在 不高山中 我羡慕 有情人
在 不高山外 我思考 哪是海

我没想过 离开它
有人想过 离开它
离开盆地 离开它
不高的山 会倒塌

海很远 但山很近
盆地生命 二十二年才出去

把心摘下 看看谁人会懂
他的不高山  会崩塌
落入观山杯里等待被融化

不高的山  如此难攀
不高的山  如此难攀
人类语言  高高的山
四年太短  如此难攀`,
		},
		{
			no: 4,
			title: "假山",
			slug: "jiashan",
			src: "/album/guanshanbei/04-jiashan.m4a",
			duration: 210,
			lyrics: `假山  藏着谁心里的鬼
假花慢慢枯萎
又靠谁 制造一座完美的
假山 不真实的音轨
是否能完美 和内心的园林 相互匹配

假山 真的石头
不作假 不会说话
假山 人造景观
没人会奢望它
去除修饰变得自然

穿梭 （真的石头）
幻梦一样的生活
斑驳 （数字假山）
幻梦一样的自我

借花窗穿堂一观
分岔口前路两难
它不动心也难安
荷叶风翻

假山  假山

它不过一座假山
它陪衬园林景观
它绕水也绕篱藩
博人一观

假山
被人摆弄的人造品
反映天气阴晴
被人摆弄的人造品
被人摆弄的人造品


时间将一切风化
它无法回答
被人摆弄的人造品
被人摆弄的人造品

山  寄托着谁 心中所想
它  不会枯萎 在歌唱

假山 真的石头
不作假 不会说话
假山 人造景观
没人会奢望它
去除修饰变得自然

她不止一座假山
她寄托心灵景观
她一生风月隔岸
如梦似幻

山 是她自己身上的
泥土和野花
五月
寄托一颗忧郁的心
来交给她`,
		},
		{
			no: 5,
			title: "宝藏山",
			slug: "baozangshan",
			src: "/album/guanshanbei/05-baozangshan.m4a",
			duration: 193,
			lyrics: `没什么听众 他们没想到我十年还在写歌
小时候哭过 晓得别人学音乐花了十万多
老朋友骗我 写的四首歌词至今也没下落
那天我发誓 发誓自己一定学写歌

学会之前 有太多的合作别人不想理
每次活动 看着群里的熟面孔拿奖品
寄宿学校 参加了合唱学发声学乐理
学了这么多最后被网暴退缩在角落里

六年前在忠山抑郁休学一年所以唱
四载的风
它带我得到了朋友的鼓励后来才有
小山与风被听见
所以坏的也可能变得好 我想是吧
粉丝一直在涨 九年五百三十八
已经很多了 这让我总是忍不住把这里 当成家

高中四年的努力把我带到了不高山
成都很好 只是还是没让我离开四川
我很爱它 但年青人还是应该出川闯闯
直到二十二岁我才来到中国东部，人群来来往往

圈子里的骂战让我很害怕
所以硬盘里屯了二十几首练习
放到最后一首都没发
看着知名人士抱怨播放量低
我无言以对 没想过太多
转身问新朋友 我们一起做音乐好吗

这里有人嫌弃 这里有人离开
这里有人哭泣 这里有人悲哀
这里横亘着无数道关
这里有人欢喜 这里总有人来
这里很多惊喜 这里很多感慨
这里是我的宝藏山`,
		},
	],
};
