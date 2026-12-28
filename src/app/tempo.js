// Finds the tempo and the beat in live sound. Sound goes in as samples, is measured, and is thrown away.
class TempoTracker {
  constructor(sr) {
    this.sr = sr; this.hop = Math.round(sr / 100); this.n = 1024; this.rate = sr / this.hop; // about 100 measurements a second
    this.buf = new Float32Array(this.n); this.win = Float32Array.from({ length: this.n }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / this.n));
    this.edges = []; for (let f = 40; f < Math.min(11000, sr / 2); f *= 1.32) this.edges.push(Math.max(1, Math.round(f * this.n / sr)));
    this.edges = [...new Set(this.edges)]; this.total = 0; this.need = this.hop; this.env = []; this.level = 0; this.offs = []; this.reset(0);
  }
  // hint: the song's saved tempo, or 0 when there is none
  reset(hint) { this.hint = hint; this.bpm = 0; this.locked = false; this.recent = []; this.away = 0; this.weak = 0; this.env.length = 0; this.last = this.frames = 0; this.beat = 0; }
  // The player said what the tempo is: look for the beat near it
  steer(bpm) { this.hint = this.bpm = bpm; this.locked = false; this.recent = []; this.away = 0; }
  push(x, now) {
    for (let i = 0; i < x.length;) {
      const m = Math.min(this.need, x.length - i); this.buf.copyWithin(0, m); this.buf.set(x.subarray(i, i + m), this.n - m); i += m; this.need -= m;
      if (!this.need) { this.need = this.hop; this.frame(); }
    }
    this.total += x.length; const t = this.total / this.sr * 1000; // callbacks arrive late, never early: trust the earliest
    this.offs.push(now - t); if (this.offs.length > 100) this.offs.shift(); this.off = Math.min(...this.offs);
    if (this.frames - this.last >= this.rate / 2) { this.last = this.frames; this.think(); return true; }
    return false;
  }
  frame() {
    const N = this.n, re = this.re ||= new Float32Array(N), im = (this.im ||= new Float32Array(N)).fill(0); let e = 0;
    for (let i = 0; i < N; i++) { e += this.buf[i] ** 2; re[i] = this.buf[i] * this.win[i]; }
    this.level = this.level * .98 + Math.sqrt(e / N) * .02; TempoTracker.fft(re, im);
    const b = []; for (let k = 0; k < this.edges.length - 1; k++) { let s = 0; for (let j = this.edges[k]; j < this.edges[k + 1]; j++) s += re[j] ** 2 + im[j] ** 2; b.push(Math.log10(1e-4 + s)); }
    // onset strength: how much each band just got louder, compared with a moment ago
    const p = this.prev2; let f = 0; if (p) for (let k = 0; k < b.length; k++) f += Math.max(0, b[k] - p[k]);
    this.prev2 = this.prev1; this.prev1 = b; this.env.push(f); this.frames++; if (this.env.length > 800) this.env.shift();
  }
  static fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; } }
    // The turning factors never change, so they are worked out once
    const w = TempoTracker.turn?.n === n ? TempoTracker.turn : TempoTracker.turn = { n, c: Float64Array.from({ length: n / 2 }, (_, k) => Math.cos(2 * Math.PI * k / n)), s: Float64Array.from({ length: n / 2 }, (_, k) => -Math.sin(2 * Math.PI * k / n)) };
    for (let len = 2; len <= n; len <<= 1) for (let h = len >> 1, step = n / len, k = 0; k < h; k++) {
      const c = w.c[k * step], s = w.s[k * step];
      for (let i = k; i < n; i += len) { const j = i + h, r = re[j] * c - im[j] * s, q = re[j] * s + im[j] * c; re[j] = re[i] - r; im[j] = im[i] - q; re[i] += r; im[i] += q; }
    }
  }
  think() {
    const L = this.env.length; this.sure = 0; if (L < this.rate * 4) return;
    // keep only peaks above the local average; favour recent sound
    const W = 20, sum = [0]; for (const v of this.env) sum.push(sum[sum.length - 1] + v);
    const x = this.env.map((v, i) => { const a = Math.max(0, i - W), b = Math.min(L, i + W); return Math.max(0, v - (sum[b] - sum[a]) / (b - a)); });
    const y = x.map((v, i) => ((x[i - 1] || 0) + 2 * v + (x[i + 1] || 0)) / 4), mean = y.reduce((a, b) => a + b, 0) / L, z = y.map((v, i) => (v - mean) * Math.exp((i - L) / (this.rate * 6)));
    const max = Math.min(L - 1, Math.ceil(this.rate * 60 / 45 * 4) + 1), ac = new Float32Array(max + 1); let r0 = 0; for (const v of z) r0 += v * v;
    for (let k = 1; k <= max; k++) { let s = 0; for (let i = k; i < L; i++) s += z[i] * z[i - k]; ac[k] = s / (r0 || 1) * Math.exp(k / (this.rate * 6)) * Math.min(2, L / (L - k)); }
    const at = l => { const i = Math.floor(l); return i + 1 > max ? 0 : ac[i] + (ac[i + 1] - ac[i]) * (l - i); };
    const comb = b => { const p = this.rate * 60 / b; let s = 0, w = 0; for (const [k, g] of [[1, 1], [2, 1], [3, .6], [4, .8]]) if (k * p < max) { s += g * at(k * p); w += g; } return s / w; };
    const centre = this.hint || 92, width = this.hint ? .22 : .75;
    const best = (lo, hi, prior) => { let r = [0, -1, 0]; for (let b = lo; b <= hi; b *= 1.002) { const c = comb(b), s = Math.max(0, c) * (prior ? Math.exp(-.5 * (Math.log2(b / centre) / width) ** 2) : 1); if (s > r[1]) r = [b, s, c]; } return r; };
    const quiet = this.level < .0008, wide = best(48, 190, true);
    if (!this.locked) {
      this.sure = wide[2]; if (quiet || wide[2] < .2) { this.recent = []; return; }
      this.recent.push(wide[0]); if (this.recent.length > 4) this.recent.shift();
      if (this.recent.length < 4 || Math.max(...this.recent) / Math.min(...this.recent) > 1.04) return;
      this.locked = true; this.bpm = wide[0]; this.recent = []; this.beat = 0;
    } else {
      const near = best(this.bpm * .92, this.bpm * 1.08, false); this.sure = quiet ? 0 : near[2];
      if (this.sure > .15) {
        this.weak = 0; const step = near[0] / this.bpm - 1; this.bpm *= 1 + step * .5;
      } else this.weak++;
      // a clearly different tempo has to win for about four seconds before we jump to it
      const ratio = Math.log2(wide[0] / this.bpm), octave = Math.abs(ratio - Math.round(ratio)) < .06;
      if (!quiet && !octave && wide[2] > .2 && wide[2] > near[2] * 1.5) { if (++this.away >= 8) { this.bpm = wide[0]; this.away = 0; this.beat = 0; } } else this.away = Math.max(0, this.away - 1);
    }
    if (this.sure <= .15 && this.beat) return;
    // where the beats fall
    const p = this.rate * 60 / this.bpm, endT = this.total / this.sr * 1000 - (this.hop - this.need) / this.sr * 1000 - this.n / 2 / this.sr * 1000;
    const pred = this.beat ? (((endT - this.beat) / 1000 * this.rate) % p + p) % p : -1; let bp = 0, bs = -1;
    for (let f = 0; f < p; f += .5) {
      let s = 0, g = 1; for (let q = L - 1 - f; q > 1; q -= p, g *= .88) { const i = Math.floor(q); s += g * (y[i] + ((y[i + 1] || 0) - y[i]) * (q - i)); }
      if (pred >= 0) s *= 1 + .5 * Math.cos(2 * Math.PI * (f - pred) / p);
      if (s > bs) { bs = s; bp = f; }
    }
    this.beat = endT - bp / this.rate * 1000;
  }
  // time of a recent beat on the page's clock
  get beatAt() { return this.beat + this.off; }
}
if (typeof module !== 'undefined') module.exports = TempoTracker;
