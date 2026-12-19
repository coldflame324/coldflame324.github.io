// Render one quiet 48-second phrase only when the listener starts the record.
export function compose(audio: AudioContext) {
	const length = 48;
	const rate = 24000;
	const loop = audio.createBuffer(2, rate * length, rate);
	const chords = [
		[38,45,52,53,60], [34,41,48,53,57],
		[41,48,55,57,60], [36,43,50,52,55],
	];
	const melody = [69,72,67,65, 64,65,60,69, 64,67,72,76, 74,67,64,62];
	function note(key: number, start: number, seconds: number, level: number, attack: number) {
		const hz = 440 * 2 ** ((key - 69) / 12);
		for (const side of [0,1]) {
			const samples = loop.getChannelData(side);
			const step = 2 * Math.PI * hz * (side ? 1.0008 : .9992) / rate;
			for (let i = 0; i < seconds * rate; i++) {
				const t = i / rate;
				const envelope = Math.min(1,t / attack) * (1-t / seconds) ** 2;
				const idx = (Math.round(start * rate) + i) % samples.length;
				samples[idx] += level * envelope * (Math.sin(i * step) + .14 * Math.sin(2.001 * i * step));
			}
		}
	}
	chords.forEach((chord, bar) => chord.forEach((key,i) => note(key,12*bar + .45*i,19,.045,3)));
	melody.forEach((key,i) => {
		note(key,3*i,7,.042,.12);
		note(key,3*i+1.5,5,.012,.25);
	});
	const source = audio.createBufferSource();
	const gain = audio.createGain();
	source.loop = true;
	source.buffer = loop;
	gain.gain.setValueAtTime(0, audio.currentTime);
	gain.gain.linearRampToValueAtTime(.65, audio.currentTime + 1.5);
	source.connect(gain).connect(audio.destination);
	source.start();
}
