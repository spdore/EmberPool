import { arrange } from "./sessions.mjs";

// The browser's audio clock owns note timing. Schedule in short batches so
// camera motion and the display refresh rate cannot change the groove.
const patches = [
  // partials, attack, decay, release, amplitude, stereo
  [[1, 0.42, 0.17, 0.06], 0.003, 0.55, 0.065, 0.195, 0.02],
  [[1, 0.21, 0.075, 0.015, 0.02], 0.004, 0.85, 0.125, 0.104, -0.23],
  [[1, 0.36, 0.14, 0.02, 0.06], 0.002, 0.47, 0.084, 0.117, 0.26],
  [[1, 0, 0, 0.09], 0.003, 1.2, 0.25, 0.097, 0.08],
  [[1, 0.12, 0.26, 0, 0.081], 0.044, 1.6, 0.09, 0.108, -0.06],
  [null, 0.007, 0.056, 0.04, 0.064, -0.32],
  [null, 0.001, 0.093, 0.052, 0.057, 0.28],
  [[1], 0.001, 0.054, 0.04, 0.132, 0.04],
  [[0, 0, 1, 0.2], 0.001, 0.024, 0.015, 0.065, 0.19],
];
export function createRadio(ctx, destination, ended) {
  const sources = new Set();
  const channels = patches.map(([harmonics, , , , , pan], i) => {
    const output = ctx.createStereoPanner();
    output.pan.value = pan;
    output.connect(destination);
    if (harmonics) {
      const wave = ctx.createPeriodicWave(
        new Float32Array(harmonics.length + 1),
        Float32Array.of(0, ...harmonics),
      );
      return { wave, output };
    }
    const noise = ctx.createBuffer(
      1,
      Math.ceil(0.55 * ctx.sampleRate),
      ctx.sampleRate,
    );
    const data = noise.getChannelData(0);
    let prev = 0;
    for (let j = 0; j < data.length; j++) {
      const v = 2 * Math.random() - 1;
      data[j] = (v + prev * (i === 5 ? 0.65 : -0.86)) * 0.54;
      prev = v;
    }
    return { noise, output };
  });
  let current,
    start,
    timer,
    stride,
    index = -1,
    offset = 0,
    cursor = 0;
  const emit = ([tick, instrument, key, gate, velocity]) => {
    const t = start + tick * stride;
    if (t < ctx.currentTime - 0.035) return;
    const { wave, noise, output } = channels[instrument];
    const [, attack, decay, release, scale] = patches[instrument];
    const source = wave ? ctx.createOscillator() : ctx.createBufferSource();
    if (wave) {
      source.setPeriodicWave(wave);
      const f = 440 * 2 ** ((key - 69) / 12);
      if (instrument === 7) {
        source.frequency.setValueAtTime(f * 1.8, t);
        source.frequency.exponentialRampToValueAtTime(f, t + 0.082);
      } else source.frequency.value = f;
    } else source.buffer = noise;
    const gain = ctx.createGain();
    const level = velocity * scale * 0.01;
    const sustain = Math.max(attack + 0.001, gate * stride);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + attack);
    gain.gain.exponentialRampToValueAtTime(
      level * Math.exp(-sustain / decay),
      t + sustain,
    );
    gain.gain.setTargetAtTime(0, t + sustain, release);
    source.connect(gain).connect(output);
    sources.add(source);
    source.onended = () => {
      sources.delete(source);
      source.disconnect();
      gain.disconnect();
    };
    source.start(t);
    source.stop(t + sustain + release * 6);
  };
  function pump() {
    const elapsed = ctx.currentTime - start;
    if (elapsed >= current.ticks * stride) {
      stop();
      ended();
      return;
    }
    while (
      cursor < current.events.length &&
      current.events[cursor][0] * stride < elapsed + 0.75
    )
      emit(current.events[cursor++]);
    timer = setTimeout(pump, 190);
  }
  function pause() {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    offset = Math.max(0, ctx.currentTime - start);
    for (const source of sources) source.stop();
    sources.clear();
  }
  function stop() {
    pause();
    index = -1;
    offset = 0;
  }
  function play(which) {
    if (index !== which) {
      stop();
      index = which;
      current = arrange(which);
      stride = 60 / (96 * current.bpm);
    }
    if (timer !== undefined) return;
    start = ctx.currentTime + 0.055 - offset;
    cursor = 0;
    while (
      cursor < current.events.length &&
      current.events[cursor][0] * stride < offset
    )
      cursor++;
    pump();
  }
  return { play, stop, pause };
}
