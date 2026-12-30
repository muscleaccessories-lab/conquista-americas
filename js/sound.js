// Conquista — sons próprios sintetizados em WebAudio (sem arquivos).
// O iPhone só libera áudio depois de um toque: chame unlock() no primeiro gesto.

export function createSound({ enabled = true } = {}) {
  let on = enabled;
  let ctx = null;
  let out = null;
  let noise = null;

  function unlock() {
    if (!on) return;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    try {
      if (!ctx) {
        ctx = new AC();
        out = ctx.createDynamicsCompressor();
        const vol = ctx.createGain();
        vol.gain.value = 0.5;
        out.connect(vol).connect(ctx.destination);
        noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
    } catch { ctx = null; }
  }

  function envelope(at, peak, dur) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    g.connect(out);
    return g;
  }

  // Nota curta; `to` desliza a frequência.
  function tone(freq, { at = 0, dur = 0.2, peak = 0.3, type = 'triangle', to } = {}) {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    o.connect(envelope(t, peak, dur));
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  // Estalo de ruído filtrado (dado na mesa, impacto, papel).
  function burst(freq, { at = 0, dur = 0.06, peak = 0.4, q = 1.2, type = 'bandpass' } = {}) {
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    src.connect(f).connect(envelope(t, peak, dur));
    src.start(t, Math.random() * 0.3, dur + 0.05);
  }

  const SOUNDS = {
    place: () => { tone(330, { dur: 0.07, peak: 0.16, to: 440 }); burst(1800, { dur: 0.03, peak: 0.12 }); },
    move: () => { burst(700, { dur: 0.09, peak: 0.14 }); burst(900, { at: 0.09, dur: 0.09, peak: 0.12 }); },
    // Quicadas cada vez mais próximas, terminando quando o dado para.
    dice: (len = 0.62) => [0, 0.3, 0.52, 0.7, 0.84, 0.95].forEach((p, i) => burst(1500 + (i % 3) * 500, { at: p * len, dur: 0.045, peak: 0.34 - i * 0.03, q: 2.2 })),
    hit: () => { tone(150, { dur: 0.16, peak: 0.5, type: 'sine', to: 55 }); burst(420, { dur: 0.08, peak: 0.3, q: 0.7 }); },
    conquer: () => [294, 392, 494].forEach((f, i) => tone(f, { at: i * 0.075, dur: 0.24, peak: 0.24 })),
    region: () => [392, 494, 587, 784].forEach((f, i) => tone(f, { at: i * 0.09, dur: 0.34, peak: 0.24 })),
    card: () => { burst(3200, { dur: 0.05, peak: 0.16, q: 0.8 }); tone(660, { at: 0.05, dur: 0.12, peak: 0.12, type: 'sine' }); },
    turn: () => { tone(523, { dur: 0.16, peak: 0.22, type: 'sine' }); tone(698, { at: 0.13, dur: 0.3, peak: 0.24, type: 'sine' }); },
    out: () => { tone(220, { dur: 0.3, peak: 0.3, to: 110 }); tone(165, { at: 0.16, dur: 0.4, peak: 0.26, to: 82 }); },
    win: () => {
      [392, 494, 587, 784, 988].forEach((f, i) => tone(f, { at: i * 0.12, dur: 0.4, peak: 0.24 }));
      [392, 587, 784].forEach((f) => tone(f, { at: 0.66, dur: 1.1, peak: 0.15, type: 'sine' }));
    },
  };

  return {
    unlock,
    play(name, ...args) {
      if (!on || !ctx || ctx.state !== 'running' || !SOUNDS[name]) return;
      try { SOUNDS[name](...args); } catch { /* áudio nunca derruba o jogo */ }
    },
    get enabled() { return on; },
    set enabled(v) { on = !!v; if (on) unlock(); },
  };
}
