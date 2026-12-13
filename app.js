/*
 * GUILTY LOOPS HD — Moteur Audio Stéréo HD & Sauvegarde Locale Téléphone
 * © 2026 Guilty Production — Tous droits réservés.
 * Usage privé strictement réservé aux membres du groupe Guilty Production.
 * Projet non commercial — Interdit à la vente et à la redistribution publique.
 */

'use strict';

const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const vib = (ms = 15) => navigator.vibrate && navigator.vibrate(ms);
const P = n => `calc(var(--u)*${n})`;

const MAX = 90;
const DMAX = 600;
const LVN = 120;
const LW = 108;
const LH = 23;
const PRE = ['DRY', 'HALL', 'PLATE', 'TAPE', 'DUBL', 'RADIO', 'CHORUS', 'DIST'];
const NP = 7;
const EDN = ['OVERDUB', 'REPLACE', 'ERASE'];
const EDS = ['DUB', 'REP', 'ERS'];
const SETTINGS_KEY = 'guilty_loops_settings_v1';

const TH = {
  'dark-walkman': { ac: '#ff7a18', bg: '#000000', tx: '#f0efe8', sub: '#6e7a7d', trk: '#162022', card: '#0f1618', pan: '#090c0d', cap: '#1b2628', disc: '#070a0b', dub: '#d95f00', rec: '#d92638' },
  'dark-cyan':    { ac: '#00e5ff', bg: '#000000', tx: '#e6fafd', sub: '#5f8082', trk: '#0c1f21', card: '#0a1516', pan: '#050b0c', cap: '#122424', disc: '#020808', dub: '#0096a8', rec: '#ff3b58' },
  'light-walkman':{ ac: '#f07d1a', bg: '#d5d5d3', tx: '#141414', sub: '#707070', trk: '#bdbdba', card: '#e4e4e1', pan: '#efefec', cap: '#161616', disc: '#101011', dub: '#d95f00', rec: '#d92638' },
  'light-bloody': { ac: '#c41212', bg: '#e8ddd5', tx: '#1a0a0a', sub: '#8a6363', trk: '#c9a9a0', card: '#dfd0c6', pan: '#f3e9e2', cap: '#2a1414', disc: '#120a0a', dub: '#7a0a0a', rec: '#e61919' }
};

/* Paramètres (sauvegardés localement sur le téléphone ; mon/fxOn/playRec restent à OFF au démarrage par sécurité) */
const S = {
  mic: 0.8,
  loop: 0.85,
  bpm: 120,
  ed: 0,
  mon: 0,
  met: 0,
  mix: 1,
  playRec: 0,
  pre: 1,
  fxw: 0.65,
  fxm: 0,
  fxOn: 0,
  snap: 1,
  devId: '',
  theme: 'dark-walkman'
};

let ctx, sr = 48000, micSrc = null, micStream = null, hpF, micG, monG, loopBus, anMic, an, fd, limiter;
let inFx = null, outFx = null, IR = {};
let capNode = null, capMode = 'none', capActive = false, capReady = null;
let playNodes = [], playStartT = 0, playBaseOff = 0;
let DB = null, ACC = '#ff7a18', cA = ACC, st = 'idle', tracks = [], recs = [], cur = -1;
let recL = [], recR = [], recLen = 0, U = null, nid = 1, rid = 1, comp = 0;
let dubBase = 0, dubWritten = 0, dubDirty = 0;
let dRec = false, dL = [], dR = [], dLen = 0, recNode = null, recPlayId = -1;
let live = new Float32Array(LVN), lvi = 0, met = null, nextT = 0, beatN = 0, taps = [];
let spin = 0, lk = '', ja = 0, fg = null, sayLock = 0, mtTimer = 0, dubPkT = 0, lastLcdT = 0, saveTimer = 0;

/* ---------- FORMAT DATE / HEURE ---------- */
function fmtDate(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} • ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fmtSr(r) {
  const v = r || sr;
  return (v / 1000).toFixed(v % 1000 ? 1 : 0) + 'kHz';
}
function fmtBytes(b) {
  if (!b || b < 1024) return (b || 0) + ' o';
  if (b < 1048576) return (b / 1024).toFixed(1) + ' Ko';
  return (b / 1048576).toFixed(2) + ' Mo';
}

/* ---------- STOCKAGE PARAMÈTRES TÉLÉPHONE ---------- */
function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) {
      const oldTh = localStorage.getItem('gl_theme');
      if (oldTh && TH[oldTh]) S.theme = oldTh;
      return;
    }
    const p = JSON.parse(raw);
    if (typeof p.mic === 'number') S.mic = Math.max(0, Math.min(1, p.mic));
    if (typeof p.loop === 'number') S.loop = Math.max(0, Math.min(1, p.loop));
    if (typeof p.bpm === 'number') S.bpm = Math.max(40, Math.min(260, p.bpm));
    if (typeof p.ed === 'number') S.ed = p.ed % 3;
    if (typeof p.mix === 'number') S.mix = p.mix ? 1 : 0;
    if (typeof p.pre === 'number') S.pre = Math.max(0, Math.min(NP, p.pre | 0));
    if (typeof p.fxw === 'number') S.fxw = Math.max(0, Math.min(1, p.fxw));
    if (typeof p.snap === 'number') S.snap = p.snap ? 1 : 0;
    if (typeof p.devId === 'string') S.devId = p.devId;
    if (typeof p.theme === 'string' && TH[p.theme]) S.theme = p.theme;
  } catch (e) {}
  /* Sécurité audio au lancement */
  S.fxOn = 0;
  S.mon = 0;
  S.playRec = 0;
}

function saveSettingsNow() {
  const payload = {
    mic: S.mic,
    loop: S.loop,
    bpm: S.bpm,
    ed: S.ed,
    mix: S.mix,
    pre: S.pre,
    fxw: S.fxw,
    snap: S.snap,
    devId: S.devId,
    theme: S.theme
  };
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(payload)); } catch (e) {}
  dbPut('settings', payload);
}

function scheduleSaveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveSettingsNow, 250);
}

async function updateStorageInfo() {
  const el = $('#mem');
  if (!el) return;
  let audioBytes = 0;
  tracks.forEach(k => { audioBytes += (k.bufL.byteLength || 0) + (k.bufR.byteLength || 0); });
  recs.forEach(r => { audioBytes += (r.bufL.byteLength || 0) + (r.bufR.byteLength || 0); });
  let extra = '';
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      if (est.quota) extra = ` / ${fmtBytes(est.quota)} dispo`;
    }
  } catch (e) {}
  el.textContent = `${tracks.length} loop(s) • ${recs.length} rec • ${fmtBytes(audioBytes)} sur ce téléphone${extra}`;
}

async function requestPhonePersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      await navigator.storage.persist();
    }
  } catch (e) {}
}

/* ---------- 8 EFFETS HD STÉRÉO ---------- */
function mkStereoIR(c, dur, decay) {
  const N = Math.round(c.sampleRate * dur);
  const b = c.createBuffer(2, N, c.sampleRate);
  const norm = 0.22;
  for (let ch = 0; ch < 2; ch++) {
    const a = b.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < N; i++) {
      const env = Math.pow(1 - i / N, decay);
      const wn = (Math.random() * 2 - 1) * env;
      lp = lp * 0.35 + wn * 0.65;
      a[i] = lp * norm;
    }
  }
  return b;
}

function mkFx(c, p, w) {
  const n = [];
  const mk = x => (n.push(x), x);
  const i = mk(c.createGain());
  const o = mk(c.createGain());
  const d = mk(c.createGain());
  const wt = mk(c.createGain());
  i.channelCount = 2;
  i.channelCountMode = 'explicit';
  i.connect(d);
  d.connect(o);
  wt.connect(o);

  const setMix = (active, val) => {
    const x = active ? Math.max(0, Math.min(1, val)) : 0;
    const t = c.currentTime || 0;
    const dg = active ? Math.cos(x * Math.PI * 0.42) : 1;
    const wg = active ? Math.sin(x * Math.PI * 0.5) : 0;
    if (c instanceof OfflineAudioContext) {
      d.gain.value = dg;
      wt.gain.value = wg;
    } else {
      d.gain.setTargetAtTime(dg, t, 0.015);
      wt.gain.setTargetAtTime(wg, t, 0.015);
    }
  };

  let connected = false;
  if (p === 1 || p === 2) {
    const k = p + '_' + c.sampleRate;
    if (!IR[k]) IR[k] = mkStereoIR(c, p === 1 ? 2.3 : 1.05, p === 1 ? 2.8 : 3.4);
    const cv = mk(c.createConvolver());
    cv.normalize = false;
    cv.buffer = IR[k];
    const hp = mk(c.createBiquadFilter());
    hp.type = 'highpass';
    hp.frequency.value = 140;
    i.connect(hp); hp.connect(cv); cv.connect(wt);
    connected = true;
  } else if (p === 3) {
    const sp = mk(c.createChannelSplitter(2)), mg = mk(c.createChannelMerger(2));
    const dL = mk(c.createDelay(1.2)), dR = mk(c.createDelay(1.2));
    dL.delayTime.value = 0.33; dR.delayTime.value = 0.495;
    const fL = mk(c.createBiquadFilter()), fR = mk(c.createBiquadFilter());
    fL.frequency.value = 2600; fR.frequency.value = 2400;
    const fbL = mk(c.createGain()), fbR = mk(c.createGain());
    fbL.gain.value = 0.38; fbR.gain.value = 0.38;
    i.connect(sp);
    sp.connect(dL, 0); sp.connect(dR, 1);
    dL.connect(fL); fL.connect(fbL); fbL.connect(dR);
    dR.connect(fR); fR.connect(fbR); fbR.connect(dL);
    fL.connect(mg, 0, 0); fR.connect(mg, 0, 1);
    mg.connect(wt);
    connected = true;
  } else if (p === 4) {
    const sp = mk(c.createChannelSplitter(2)), mg = mk(c.createChannelMerger(2));
    const dR = mk(c.createDelay(0.1));
    dR.delayTime.value = 0.021;
    i.connect(sp); sp.connect(mg, 0, 0); sp.connect(dR, 1); dR.connect(mg, 0, 1);
    mg.connect(wt);
    connected = true;
  } else if (p === 5) {
    const bp = mk(c.createBiquadFilter()), hp = mk(c.createBiquadFilter());
    bp.type = 'bandpass'; bp.frequency.value = 1350; bp.Q.value = 1.0;
    hp.type = 'highpass'; hp.frequency.value = 320;
    i.connect(bp); bp.connect(hp); hp.connect(wt);
    connected = true;
  } else if (p === 6) {
    const sp = mk(c.createChannelSplitter(2)), mg = mk(c.createChannelMerger(2));
    const dL = mk(c.createDelay(0.1)), dR = mk(c.createDelay(0.1));
    dL.delayTime.value = 0.018; dR.delayTime.value = 0.022;
    const oL = mk(c.createOscillator()), oR = mk(c.createOscillator());
    const gL = mk(c.createGain()), gR = mk(c.createGain());
    oL.frequency.value = 0.9; oR.frequency.value = 1.15;
    gL.gain.value = 0.004; gR.gain.value = 0.0045;
    oL.connect(gL); gL.connect(dL.delayTime); oL.start();
    oR.connect(gR); gR.connect(dR.delayTime); oR.start();
    i.connect(sp); sp.connect(dL, 0); sp.connect(dR, 1);
    dL.connect(mg, 0, 0); dR.connect(mg, 0, 1); mg.connect(wt);
    connected = true;
  } else if (p === 7) {
    const ws = mk(c.createWaveShaper()), lp = mk(c.createBiquadFilter()), tr = mk(c.createGain());
    const k = new Float32Array(2048);
    for (let j = 0; j < 2048; j++) k[j] = Math.tanh((j / 1024 - 1) * 4.5);
    ws.curve = k; ws.oversample = '4x';
    lp.type = 'lowpass'; lp.frequency.value = 5200;
    tr.gain.value = 0.62;
    i.connect(ws); ws.connect(lp); lp.connect(tr); tr.connect(wt);
    connected = true;
  }

  setMix(connected && w > 0, w);
  return { i, o, d, wt, n, setMix, hasFx: connected };
}

const killFx = f => f && f.n.forEach(x => { try { x.disconnect(); x.stop && x.stop(); } catch (e) {} });

function rebuildFx() {
  if (!ctx) return;
  if (inFx) { try { micG.disconnect(inFx.i); } catch (e) {} killFx(inFx); }
  if (outFx) { try { loopBus.disconnect(outFx.i); } catch (e) {} killFx(outFx); }
  inFx = mkFx(ctx, S.pre, S.fxw);
  outFx = mkFx(ctx, S.pre, S.fxw);
  micG.connect(inFx.i);
  inFx.o.connect(monG);
  inFx.o.connect(anMic);
  if (capNode) inFx.o.connect(capNode);
  loopBus.connect(outFx.i);
  outFx.o.connect(limiter);
  outFx.o.connect(an);
  applyFx();
}

function applyFx() {
  if (!ctx || !inFx || !outFx) return;
  const on = !!(S.fxOn && S.pre > 0);
  const recMode = (st === 'rec' || st === 'dub' || dRec);
  inFx.setMix(on && recMode, S.fxw);
  outFx.setMix(on && !recMode, S.fxw);
}

/* ---------- MOTEUR AUDIO HD STÉRÉO ---------- */
function boot() {
  if (ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  ctx = new AC({ latencyHint: 'interactive' });
  sr = ctx.sampleRate;

  hpF = ctx.createBiquadFilter();
  hpF.type = 'highpass'; hpF.frequency.value = 35; hpF.Q.value = 0.707;

  micG = ctx.createGain();
  micG.channelCount = 2; micG.channelCountMode = 'explicit';

  monG = ctx.createGain();
  monG.gain.value = 0;

  loopBus = ctx.createGain();
  loopBus.channelCount = 2; loopBus.channelCountMode = 'explicit';
  loopBus.gain.value = S.loop;

  anMic = ctx.createGain();
  anMic.gain.value = 0;

  an = ctx.createAnalyser();
  an.fftSize = 128; an.smoothingTimeConstant = 0.8;
  fd = new Uint8Array(an.frequencyBinCount);

  limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1.5;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.12;

  hpF.connect(micG);
  monG.connect(limiter);
  anMic.connect(an);
  limiter.connect(ctx.destination);

  comp = Math.round(Math.min(0.22, ((ctx.baseLatency || 0) + (ctx.outputLatency || 0) + 0.025) * sr));

  tracks.forEach(k => {
    if (k.sr && k.sr !== sr) {
      k.bufL = resamp(k.bufL, k.sr, sr);
      k.bufR = resamp(k.bufR, k.sr, sr);
      k.sr = sr;
      k.pk = peaksStereo(k.bufL, k.bufR, 160);
    }
    k.ab = makeAudioBuf(k.bufL, k.bufR);
  });

  recs.forEach(r => {
    if (r.sr && r.sr !== sr) {
      r.bufL = resamp(r.bufL, r.sr, sr);
      r.bufR = resamp(r.bufR, r.sr, sr);
      r.sr = sr;
      r.pk = peaksStereo(r.bufL, r.bufR, 160);
    }
  });

  rebuildFx();
  ui();
}

function makeAudioBuf(L, R) {
  if (!ctx) return null;
  const b = ctx.createBuffer(2, L.length, sr);
  b.copyToChannel(L, 0);
  b.copyToChannel(R, 1);
  return b;
}

async function ensureCapture() {
  if (capNode) return;
  if (capReady) return capReady;
  capReady = (async () => {
    if (ctx.audioWorklet && typeof Blob !== 'undefined') {
      try {
        const code = `class CapProc extends AudioWorkletProcessor{
          constructor(){super();this.on=false;this.l=new Float32Array(2048);this.r=new Float32Array(2048);this.k=0;
            this.port.onmessage=e=>{if(e.data==='on'){this.on=true;this.k=0}else if(e.data==='off'){
              if(this.k>0){const l=this.l.slice(0,this.k),r=this.r.slice(0,this.k);this.port.postMessage({l,r},[l.buffer,r.buffer]);this.k=0}this.on=false}}}
          process(ins){if(!this.on)return true;const a=ins[0];if(!a||!a.length)return true;
            const c0=a[0],c1=a[1]||c0,n=c0.length;
            for(let i=0;i<n;i++){this.l[this.k]=c0[i];this.r[this.k]=c1[i];
              if(++this.k>=2048){const l=this.l,r=this.r;this.port.postMessage({l,r},[l.buffer,r.buffer]);this.l=new Float32Array(2048);this.r=new Float32Array(2048);this.k=0}}
            return true}}
        registerProcessor('gl-cap',CapProc);`;
        const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
        await ctx.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);
        capNode = new AudioWorkletNode(ctx, 'gl-cap', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' });
        capNode.port.onmessage = e => onCaptureChunk(e.data.l, e.data.r);
        if (inFx) inFx.o.connect(capNode);
        capMode = 'worklet';
        return;
      } catch (e) {}
    }
    /* Repli compatible WebView / AppCreator24 */
    const sp = ctx.createScriptProcessor(4096, 2, 2);
    const z = ctx.createGain();
    z.gain.value = 0;
    sp.onaudioprocess = e => {
      if (!capActive) return;
      const ib = e.inputBuffer;
      const l = ib.getChannelData(0).slice();
      const r = (ib.numberOfChannels > 1 ? ib.getChannelData(1) : ib.getChannelData(0)).slice();
      onCaptureChunk(l, r);
    };
    if (inFx) inFx.o.connect(sp);
    sp.connect(z);
    z.connect(ctx.destination);
    capNode = sp;
    capMode = 'sp';
  })();
  return capReady;
}

function setCap(on) {
  capActive = on;
  if (capNode && capMode === 'worklet') capNode.port.postMessage(on ? 'on' : 'off');
}

function onCaptureChunk(l, r) {
  const n = l.length;
  let pk = 0;
  for (let i = 0; i < n; i += 4) {
    const v = Math.max(Math.abs(l[i]), Math.abs(r[i]));
    if (v > pk) pk = v;
  }
  if (st === 'rec' || (dRec && st === 'idle')) {
    live[lvi] = Math.min(1, pk);
    lvi = (lvi + 1) % LVN;
  }

  if (st === 'rec') {
    recL.push(l); recR.push(r); recLen += n;
    if (recLen >= MAX * sr) fin(false);
  } else if (st === 'dub' && tracks[cur]) {
    const k = tracks[cur], L = k.bufL.length, bL = k.bufL, bR = k.bufR;
    const aL = k.ab ? k.ab.getChannelData(0) : null;
    const aR = k.ab ? k.ab.getChannelData(1) : null;
    for (let i = 0; i < n; i++) {
      const w = ((dubBase + dubWritten + i - comp) % L + L) % L;
      let vL, vR;
      if (S.ed === 2) { vL = 0; vR = 0; }
      else if (S.ed === 1) { vL = l[i]; vR = r[i]; }
      else { vL = Math.tanh(bL[w] + l[i] * 0.88); vR = Math.tanh(bR[w] + r[i] * 0.88); }
      bL[w] = vL; bR[w] = vR;
      if (aL) { aL[w] = vL; aR[w] = vR; }
    }
    dubWritten += n;
    dubDirty = 1;
  }

  if (dRec) {
    if (playNodes.length && (st === 'play' || (st === 'dub' && S.playRec) || (st === 'rec' && S.playRec))) {
      const mL = new Float32Array(n), mR = new Float32Array(n);
      const act = (S.mix ? tracks : [tracks[cur]]).filter(k => k && !k.m);
      const g = S.loop / Math.sqrt(Math.max(1, act.length));
      const baseSec = Math.max(0, ctx.currentTime - playStartT) + playBaseOff - n / sr;
      for (let i = 0; i < n; i++) {
        let sL = l[i], sR = r[i];
        const tSamp = Math.floor((baseSec + i / sr) * sr);
        for (const k of act) {
          const L = k.bufL.length, idx = ((tSamp % L) + L) % L;
          sL += k.bufL[idx] * g; sR += k.bufR[idx] * g;
        }
        mL[i] = Math.tanh(sL); mR[i] = Math.tanh(sR);
      }
      dL.push(mL); dR.push(mR);
    } else {
      dL.push(l); dR.push(r);
    }
    dLen += n;
    if (dLen >= DMAX * sr) finDirectRec();
  }
}

/* ---------- LECTURE NATIVE HD STÉRÉO ---------- */
function stopLoops() {
  if (!playNodes.length) return;
  const now = ctx ? ctx.currentTime : 0;
  playNodes.forEach(p => {
    try {
      p.g.gain.cancelScheduledValues(now);
      p.g.gain.setValueAtTime(p.g.gain.value, now);
      p.g.gain.linearRampToValueAtTime(0, now + 0.008);
      p.s.stop(now + 0.012);
    } catch (e) {}
  });
  playNodes = [];
}

function startLoops(offsetSec = 0) {
  stopLoops();
  if (!ctx || !tracks.length) return;
  const list = (S.mix ? tracks : [tracks[cur]]).filter(Boolean);
  if (!list.length) return;
  const activeCount = Math.max(1, list.filter(k => !k.m).length);
  const norm = 1 / Math.sqrt(activeCount);
  const t0 = ctx.currentTime + 0.012;
  playStartT = t0;
  playBaseOff = offsetSec;
  list.forEach(k => {
    if (!k.ab) k.ab = makeAudioBuf(k.bufL, k.bufR);
    const s = ctx.createBufferSource();
    const g = ctx.createGain();
    s.buffer = k.ab;
    s.loop = true;
    const dur = k.bufL.length / sr;
    const off = ((offsetSec % dur) + dur) % dur;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(k.m ? 0 : norm, t0 + 0.008);
    s.connect(g);
    g.connect(loopBus);
    s.start(t0, off);
    playNodes.push({ k, s, g });
  });
}

function refreshLoopGains() {
  if (!ctx || !playNodes.length) return;
  const active = Math.max(1, playNodes.filter(p => !p.k.m).length);
  const norm = 1 / Math.sqrt(active);
  const now = ctx.currentTime;
  playNodes.forEach(p => p.g.gain.setTargetAtTime(p.k.m ? 0 : norm, now, 0.015));
}

function curPlaySec() {
  if (!ctx) return 0;
  return Math.max(0, ctx.currentTime - playStartT) + playBaseOff;
}

/* ---------- MICRO / USB OTG ---------- */
async function refreshInputs() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  try {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
    const sel = $('#ain'), val = S.devId;
    sel.innerHTML = '<option value="">Micro / Carte son par défaut</option>' +
      devs.map((d, i) => `<option value="${esc(d.deviceId)}"${d.deviceId === val ? ' selected' : ''}>${esc(d.label || 'Entrée audio ' + (i + 1))}</option>`).join('');
  } catch (e) {}
}

async function getMic(force) {
  boot();
  await ctx.resume();
  await ensureCapture();
  if (micSrc && !force) return true;
  if (micStream) { micStream.getTracks().forEach(t => t.stop()); micStream = null; }
  if (micSrc) { try { micSrc.disconnect(); } catch (e) {} micSrc = null; }
  try {
    const ac = {
      channelCount: { ideal: 2 },
      sampleRate: { ideal: 48000 },
      sampleSize: { ideal: 24 },
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false
    };
    if (S.devId) ac.deviceId = { exact: S.devId };
    micStream = await navigator.mediaDevices.getUserMedia({ audio: ac });
    micSrc = ctx.createMediaStreamSource(micStream);
    micSrc.connect(hpF);
    refreshInputs();
    const ch = micStream.getAudioTracks()[0]?.getSettings?.().channelCount || 2;
    say(`HD ${fmtSr(sr)} • ${ch > 1 ? 'STÉRÉO' : 'PRÊT'}`);
    return true;
  } catch (e) {
    if (S.devId) { S.devId = ''; saveSettingsNow(); return getMic(true); }
    say('MICRO REFUSÉ');
    return false;
  }
}

/* ---------- MÉTRONOME ---------- */
function startMet() {
  stopMet(); boot(); ctx.resume();
  const bp = 60 / S.bpm, t = tracks[cur], pl = t && (st === 'play' || st === 'dub');
  const pos = pl ? (curPlaySec() % (t.bufL.length / sr)) : 0;
  nextT = ctx.currentTime + 0.05 + (pl ? (bp - pos % bp) % bp : 0);
  beatN = pl ? Math.round(pos / bp) : 0;
  met = setInterval(() => {
    const b = 60 / S.bpm;
    while (nextT < ctx.currentTime + 0.12) {
      const w = beatN % 4, tm = nextT;
      clk(tm, !w);
      setTimeout(() => flash(w), Math.max(0, (tm - ctx.currentTime) * 1000));
      beatN++;
      nextT += b;
    }
  }, 25);
}

function stopMet() { clearInterval(met); met = null; }

function clk(t, acc) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.value = acc ? 1500 : 1000;
  g.gain.setValueAtTime(0.35, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
  o.connect(g); g.connect(limiter);
  o.start(t); o.stop(t + 0.065);
}

function flash(b) {
  const m = $('#mtr'); m.classList.remove('f'); void m.offsetWidth; m.classList.add('f');
  [...$('#mled').children].forEach((l, i) => l.classList.toggle('on', i === b));
  const p = $('#pl'); p.classList.add('pulse'); setTimeout(() => p.classList.remove('pulse'), 160);
}

/* ---------- UTILITAIRES STÉRÉO ---------- */
function mergeStereo(cL, cR, len) {
  const L = new Float32Array(len), R = new Float32Array(len);
  let o = 0, mL = 0, mR = 0, diff = 0;
  for (let k = 0; k < cL.length; k++) {
    const a = cL[k], b = cR[k], n = Math.min(a.length, len - o);
    for (let i = 0; i < n; i++) {
      const vl = a[i], vr = b[i];
      L[o + i] = vl; R[o + i] = vr;
      const al = Math.abs(vl), ar = Math.abs(vr);
      if (al > mL) mL = al; if (ar > mR) mR = ar;
      if (Math.abs(vl - vr) > 1e-4) diff = 1;
    }
    o += n;
  }
  if (mR < 1e-5 && mL > 1e-4) { R.set(L); diff = 0; }
  else if (mL < 1e-5 && mR > 1e-4) { L.set(R); diff = 0; }
  return { L, R, stereo: !!diff };
}

function applyFade(L, R) {
  const f = Math.min(Math.round(sr * 0.006), L.length >> 2);
  for (let i = 0; i < f; i++) {
    const k = i / f;
    L[i] *= k; L[L.length - 1 - i] *= k;
    R[i] *= k; R[R.length - 1 - i] *= k;
  }
}

function resamp(f, a, b) {
  if (!a || a === b) return f;
  const n = Math.round(f.length * b / a), o = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * a / b, k = p | 0, q = p - k;
    o[i] = f[k] * (1 - q) + (f[k + 1] ?? f[k]) * q;
  }
  return o;
}

function peaksStereo(L, R, n) {
  const o = new Float32Array(n), k = L.length / n;
  for (let i = 0; i < n; i++) {
    let m = 0;
    const a = i * k | 0, b = Math.min(L.length, (i + 1) * k | 0);
    for (let j = a; j < b; j += 3) {
      const v = Math.max(Math.abs(L[j]), Math.abs(R[j]));
      if (v > m) m = v;
    }
    o[i] = m;
  }
  return o;
}

/* ---------- DIRECT RECORDER ---------- */
async function toggleDirectRec() {
  boot(); await ctx.resume(); vib(20);
  if (!dRec) {
    if (!(await getMic())) return;
    stopRecPlay();
    dL = []; dR = []; dLen = 0;
    if (st === 'idle') live.fill(0);
    dRec = true; setCap(true);
    say('DIRECT RECORDER HD ACTIF');
    ui();
  } else {
    finDirectRec();
  }
}

function finDirectRec() {
  if (!dRec) return;
  dRec = false;
  if (st !== 'rec' && st !== 'dub') setCap(false);
  if (dLen < sr * 0.2) { dL = []; dR = []; dLen = 0; say('ENREGISTREMENT TROP COURT'); ui(); return; }
  const { L, R, stereo } = mergeStereo(dL, dR, dLen);
  dL = []; dR = []; dLen = 0;
  applyFade(L, R);
  const r = { id: rid++, name: 'REC ' + pad(recs.length + 1), bufL: L, bufR: R, sr, ts: Date.now(), stereo, pk: peaksStereo(L, R, 160) };
  recs.push(r);
  saveRec(r); saveMeta(); updateStorageInfo();
  say('AUDIO HD SAUVEGARDÉ (' + (L.length / sr).toFixed(1) + ' s)');
  ui(); rl();
}

function stopRecPlay() {
  if (recNode) { try { recNode.onended = null; recNode.stop(); recNode.disconnect(); } catch (e) {} recNode = null; }
  recPlayId = -1;
}

function playRecItem(i) {
  const r = recs[i]; if (!r) return;
  boot(); ctx.resume();
  if (recPlayId === r.id) { stopRecPlay(); rl(); return; }
  stopRecPlay();
  if (st === 'play' || st === 'dub') stop();
  const s = ctx.createBufferSource();
  s.buffer = makeAudioBuf(r.bufL, r.bufR);
  s.connect(limiter); s.connect(an);
  s.onended = () => { if (recPlayId === r.id) { recPlayId = -1; recNode = null; rl(); } };
  s.start();
  recNode = s; recPlayId = r.id;
  rl();
}

function removeRecAt(i) {
  const [r] = recs.splice(i, 1); if (!r) return;
  if (recPlayId === r.id) stopRecPlay();
  if (DB) try { os('readwrite').delete('r' + r.id); } catch (e) {}
  saveMeta(); updateStorageInfo();
  say('AUDIO SUPPRIMÉ'); ui(); rl();
}

function recToLoop(i) {
  const r = recs[i]; if (!r) return;
  const L = r.bufL.slice(), R = r.bufR.slice();
  const k = { id: nid++, name: r.name.replace(/^REC/, 'LOOP'), bufL: L, bufR: R, ab: makeAudioBuf(L, R), sr, ts: Date.now(), stereo: r.stereo, m: 0, pk: peaksStereo(L, R, 160) };
  tracks.push(k); cur = tracks.length - 1;
  saveTrack(k); saveMeta(); updateStorageInfo();
  say('COPIÉ DANS LES LOOPS'); ui(); rl();
}

/* ---------- LOOPER LOGIC ---------- */
async function press() {
  boot(); await ctx.resume(); vib(20); stopRecPlay();
  if (st === 'idle') {
    if (cur < 0) {
      if (!(await getMic())) return;
      recL = []; recR = []; recLen = 0; live.fill(0); st = 'rec';
      setCap(true);
      if (S.playRec && tracks.length) startLoops(0); else stopLoops();
      say(S.playRec ? 'REC HD (LOOPS ACTIVES)' : 'REC HD (LOOPS COUPÉES)');
    } else {
      st = 'play'; startLoops(0); if (S.met) startMet();
    }
  } else if (st === 'rec') {
    if (recLen < sr * 0.25) {
      recL = []; recR = []; recLen = 0; st = 'idle';
      if (!dRec) setCap(false);
      stopLoops();
      say('TROP COURT');
    } else {
      fin(false);
    }
  } else if (st === 'play') {
    if (!tracks[cur] || !(await getMic())) return;
    beginDub();
  } else if (st === 'dub') {
    const off = curPlaySec();
    endDub(); st = 'play'; startLoops(off);
  }
  ui();
}

function stop() {
  vib(); stopRecPlay();
  if (st === 'rec') {
    if (recLen >= sr * 0.25) fin(true);
    else { recL = []; recR = []; recLen = 0; st = 'idle'; if (!dRec) setCap(false); stopLoops(); }
  } else if (st === 'dub') { endDub(); st = 'idle'; stopLoops(); }
  else if (st === 'play') { st = 'idle'; stopLoops(); }
  ui();
}

function clr() {
  vib(30);
  if (st === 'rec') {
    recL = []; recR = []; recLen = 0; live.fill(0); st = 'idle';
    if (!dRec) setCap(false);
    stopLoops(); say('ENREGISTREMENT ANNULÉ'); ui(); return;
  }
  if (st === 'dub') {
    if (!dRec) setCap(false);
    stopLoops();
    if (U) { const f = U; U = null; f(); }
    st = 'idle'; say('OVERDUB ANNULÉ'); ui(); rl(); return;
  }
  if (cur >= 0) removeAt(cur);
  ui(); rl();
}

function fin(stopAfter) {
  if (st !== 'rec') return;
  if (!dRec) setCap(false);
  stopLoops();
  let { L, R, stereo } = mergeStereo(recL, recR, recLen);
  recL = []; recR = []; recLen = 0;

  if (S.playRec && S.mix && tracks.length) {
    if (comp > 0 && comp < L.length) {
      const sL = new Float32Array(L.length), sR = new Float32Array(R.length);
      for (let i = 0; i < L.length; i++) { const j = (i + comp) % L.length; sL[i] = L[j]; sR[i] = R[j]; }
      L = sL; R = sR;
    }
    if (S.snap) {
      const base = tracks[0].bufL.length, ratio = L.length / base;
      const mult = ratio >= 0.75 ? Math.max(1, Math.round(ratio)) : 0.5;
      const target = Math.round(base * mult);
      if (Math.abs(L.length - target) / target <= 0.15) {
        const tL = new Float32Array(target), tR = new Float32Array(target);
        const n = Math.min(L.length, target);
        tL.set(L.subarray(0, n)); tR.set(R.subarray(0, n));
        L = tL; R = tR;
      }
    }
  }

  applyFade(L, R);
  const k = { id: nid++, name: 'LOOP ' + pad(tracks.length + 1), bufL: L, bufR: R, ab: makeAudioBuf(L, R), sr, ts: Date.now(), stereo, m: 0, pk: peaksStereo(L, R, 160) };
  tracks.push(k); cur = tracks.length - 1;
  if (S.snap && tracks.length === 1) { snapBpm(L.length); saveSettingsNow(); }
  st = stopAfter ? 'idle' : 'play';
  if (!stopAfter) startLoops(0);
  U = () => removeAt(tracks.indexOf(k));
  saveTrack(k); saveMeta(); updateStorageInfo();
  if (S.met) startMet();
  say('LOOP HD SAUVEGARDÉE (' + (L.length / sr).toFixed(1) + ' s)');
  ui(); rl();
}

function beginDub() {
  const k = tracks[cur], bL = k.bufL.slice(), bR = k.bufR.slice(), L = k.bufL.length;
  const offSec = curPlaySec();
  dubBase = Math.floor(((offSec * sr) % L + L) % L);
  dubWritten = 0; dubDirty = 0;
  U = () => {
    k.bufL.set(bL); k.bufR.set(bR);
    k.ab = makeAudioBuf(k.bufL, k.bufR);
    k.pk = peaksStereo(k.bufL, k.bufR, 160);
    saveTrack(k);
    if (st === 'play') startLoops(curPlaySec());
    ui();
  };
  st = 'dub';
  if (!S.playRec) { stopLoops(); playStartT = ctx.currentTime; playBaseOff = offSec; }
  setCap(true);
  say(S.playRec ? EDN[S.ed] + ' ACTIF' : EDN[S.ed] + ' (REC+PLAY OFF)');
}

function endDub() {
  if (!dRec) setCap(false);
  const k = tracks[cur];
  if (k) {
    k.ab = makeAudioBuf(k.bufL, k.bufR);
    k.pk = peaksStereo(k.bufL, k.bufR, 160);
    saveTrack(k);
  }
}

function removeAt(i) {
  const [k] = tracks.splice(i, 1); if (!k) return;
  if (DB) try { os('readwrite').delete('t' + k.id); } catch (e) {}
  U = () => { tracks.splice(i, 0, k); cur = i; saveTrack(k); saveMeta(); updateStorageInfo(); ui(); rl(); };
  cur = tracks.length ? Math.min(i, tracks.length - 1) : -1;
  if (!tracks.length) { st = 'idle'; stopLoops(); }
  else if (st === 'play') startLoops(curPlaySec());
  saveMeta(); updateStorageInfo();
  say('LOOP SUPPRIMÉE • UNDO'); ui(); rl();
}

function undo() {
  if (U) { const f = U; U = null; f(); say('UNDO'); ui(); rl(); }
  else say('RIEN À ANNULER');
}

function newLoop() {
  if (st === 'rec') stop();
  if (st === 'dub') { endDub(); st = 'idle'; stopLoops(); }
  else if (st === 'play') { st = 'idle'; stopLoops(); }
  cur = -1;
  say('NOUVELLE LOOP • TAP DISC'); ui(); rl();
}

function snapBpm(len) {
  const L = len / sr;
  let n = Math.max(1, Math.round(L * S.bpm / 60));
  if (n > 4) n = Math.round(n / 4) * 4 || 4;
  S.bpm = Math.max(40, Math.min(260, 60 * n / L));
}

function tap() {
  const n = performance.now();
  taps = taps.filter(x => n - x < 2500).concat(n).slice(-8);
  vib(12);
  if (taps.length < 3) return say('TAP…');
  const iv = [];
  for (let i = 1; i < taps.length; i++) iv.push(taps[i] - taps[i - 1]);
  let b = 60000 / (iv.reduce((a, x) => a + x, 0) / iv.length);
  while (b < 70) b *= 2; while (b > 190) b /= 2;
  S.bpm = Math.round(b);
  saveSettingsNow();
  if (S.met) startMet();
  say('TEMPO ' + S.bpm); ui();
}

/* ---------- ÉCRAN LCD DOT ÉLARGI ---------- */
const F = {};
'0:3E5149453E 1:00427F4000 2:4261514946 3:2141454B31 4:1814127F10 5:2745454539 6:3C4A494930 7:0171090503 8:3649494936 9:064949291E A:7E1111117E B:7F49494936 C:3E41414122 D:7F4141221C E:7F49494941 F:7F09090901 G:3E4149497A H:7F0808087F I:00417F4100 K:7F08142241 L:7F40404040 M:7F020C027F N:7F0408107F O:3E4141413E P:7F09090906 R:7F09192946 S:4649494931 T:01017F0101 U:3F4040403F V:1F2040201F W:3F4038403F X:6314081463 Y:0708700807'
  .split(' ').forEach(e => { F[e[0]] = e.slice(2).match(/../g).map(h => parseInt(h, 16)); });
F[':'] = [20]; F[' '] = [0, 0, 0]; F['-'] = [8, 8, 8, 8, 8]; F['/'] = [32, 16, 8, 4, 2];

const LC = { st: 'READY', md: 'OVERDUB', tm: '00:00:00' };
const lcv = $('#lc'), lx = lcv.getContext('2d'), G = new Uint8Array(LW * LH), lcdBg = document.createElement('canvas');

function put(s, x, y, k) {
  for (const ch of s) {
    const g = F[ch] || F[' '];
    g.forEach((col, c) => {
      for (let r = 0; r < 7; r++) if (col >> r & 1) {
        for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) {
          const X = x + c * k + a, Y = y + r * k + b;
          if (X >= 0 && X < LW && Y >= 0 && Y < LH) G[Y * LW + X] = 1;
        }
      }
    });
    x += (g.length + 1) * k;
  }
}

function wd(s, k) {
  let w = 0;
  for (const ch of s) w += ((F[ch] || F[' ']).length + 1) * k;
  return w - k;
}

function wavePk() {
  if (st === 'rec' || (dRec && st === 'idle')) {
    const o = new Float32Array(LVN);
    for (let i = 0; i < LVN; i++) o[i] = live[(lvi + i) % LVN];
    return o;
  }
  if (S.mix && tracks.length) {
    const o = new Float32Array(160);
    for (const k of tracks) if (!k.m) for (let i = 0; i < 160; i++) o[i] = Math.max(o[i], k.pk[i]);
    return o;
  }
  return tracks[cur] ? tracks[cur].pk : null;
}

function lcd() {
  const d = Math.min(2, devicePixelRatio || 1);
  const W = Math.round(lcv.clientWidth * d), H = Math.round(lcv.clientHeight * d);
  if (!W || !H) return;
  const p = W / LW, py = H / LH, r = Math.min(p, py) * 0.36;
  if (lcv.width !== W || lcv.height !== H) {
    lcv.width = W; lcv.height = H; lcdBg.width = W; lcdBg.height = H;
    const bx = lcdBg.getContext('2d');
    bx.clearRect(0, 0, W, H);
    bx.fillStyle = '#ffffff12';
    bx.beginPath();
    for (let y = 0; y < LH; y++) for (let x = 0; x < LW; x++) {
      const X = (x + 0.5) * p, Y = (y + 0.5) * py;
      bx.moveTo(X + r, Y); bx.arc(X, Y, r, 0, 6.2832);
    }
    bx.fill();
  }
  G.fill(0);
  const pk = wavePk();
  if (!pk) {
    put(LC.st, 1, 0, 1);
    put(EDN[S.ed], LW - 1 - wd(EDN[S.ed], 1), 0, 1);
    put(LC.tm, (LW - wd(LC.tm, 2)) / 2 | 0, 9, 2);
  } else {
    put(LC.st, 1, 0, 1);
    if (LC.md) put(LC.md, 52, 0, 1);
    put(LC.tm, LW - 1 - wd(LC.tm, 1), 0, 1);
    for (let x = 0; x < LW; x++) {
      const v = pk[Math.min(pk.length - 1, x * pk.length / LW | 0)];
      const h = Math.round(Math.min(1, v) * 6);
      for (let r0 = -h; r0 <= h; r0++) {
        const y = 16 + r0;
        if (y >= 9 && y < LH) G[y * LW + x] = 1;
      }
    }
    const t = tracks[cur] || (S.mix ? tracks[0] : null);
    if (t && (st === 'play' || st === 'dub')) {
      const dur = t.bufL.length / sr, prog = (curPlaySec() % dur) / dur;
      const px = Math.min(LW - 1, prog * LW | 0);
      for (let y = 9; y < LH; y++) G[y * LW + px] = 2;
    }
  }
  lx.clearRect(0, 0, W, H);
  lx.drawImage(lcdBg, 0, 0);
  for (const v of [1, 2]) {
    lx.fillStyle = v === 1 ? cA : '#fff';
    lx.shadowColor = lx.fillStyle;
    lx.shadowBlur = p * 1.2;
    lx.beginPath();
    for (let i = 0; i < G.length; i++) if (G[i] === v) {
      const X = (i % LW + 0.5) * p, Y = ((i / LW | 0) + 0.5) * py;
      lx.moveTo(X + r, Y); lx.arc(X, Y, r, 0, 6.2832);
    }
    lx.fill();
  }
  lx.shadowBlur = 0;
}

/* ---------- DISQUE ---------- */
function disc(p, act) {
  const c = $('#cv'), W = c.clientWidth * Math.min(2, devicePixelRatio || 1) | 0;
  if (!W) return;
  if (c.width !== W) { c.width = W; c.height = W; }
  const x = c.getContext('2d'), TAU = 6.2832, Q = -1.5708, c0 = 160.5;
  x.setTransform(W / 321, 0, 0, W / 321, 0, 0);
  x.clearRect(0, 0, 321, 321);
  x.lineCap = 'round';
  const N = 72, hd = p * N;
  x.fillStyle = '#ffffff30'; x.beginPath();
  for (let i = Math.ceil(hd); i < N; i++) { const a = i / N * TAU + Q, X = c0 + Math.cos(a) * 152, Y = c0 + Math.sin(a) * 152; x.moveTo(X + 1.5, Y); x.arc(X, Y, 1.5, 0, TAU); }
  x.fill();
  x.fillStyle = cA; x.shadowColor = cA; x.shadowBlur = 6; x.beginPath();
  for (let i = 0; i < hd; i++) { const a = i / N * TAU + Q, X = c0 + Math.cos(a) * 152, Y = c0 + Math.sin(a) * 152; x.moveTo(X + 2.1, Y); x.arc(X, Y, 2.1, 0, TAU); }
  x.fill(); x.shadowBlur = 0;
  x.save(); x.translate(c0, c0); x.rotate((ja + spin) * 0.01745);
  x.strokeStyle = '#ffffff26'; x.lineWidth = 1.6; x.beginPath();
  for (let i = 0; i < 90; i++) if (i % 10) { const a = i / 90 * TAU; x.moveTo(Math.cos(a) * 131, Math.sin(a) * 131); x.lineTo(Math.cos(a) * 137, Math.sin(a) * 137); }
  x.stroke();
  x.strokeStyle = cA; x.lineWidth = 2.4; x.beginPath();
  for (let i = 0; i < 9; i++) { const a = i / 9 * TAU; x.moveTo(Math.cos(a) * 131, Math.sin(a) * 131); x.lineTo(Math.cos(a) * 144, Math.sin(a) * 144); }
  x.stroke(); x.restore();
  const R = 64;
  let g = x.createLinearGradient(c0 - R, c0 - R, c0 + R, c0 + R);
  g.addColorStop(0, '#f4f4f4'); g.addColorStop(0.5, '#6b6b6b'); g.addColorStop(1, '#d9d9d9');
  x.beginPath(); x.arc(c0, c0, R + 2, 0, TAU); x.strokeStyle = g; x.lineWidth = 3.4; x.stroke();
  g = x.createRadialGradient(c0, c0 - 18, 4, c0, c0, R);
  g.addColorStop(0, '#1b2125'); g.addColorStop(1, '#030405');
  x.beginPath(); x.arc(c0, c0, R, 0, TAU); x.fillStyle = g; x.fill();
  x.lineWidth = 3; x.strokeStyle = '#ffffff1c'; x.beginPath(); x.arc(c0, c0, 57, 0, TAU); x.stroke();
  if (p > 0) { x.strokeStyle = cA; x.shadowColor = cA; x.shadowBlur = 5; x.beginPath(); x.arc(c0, c0, 57, Q, Q + p * TAU); x.stroke(); x.shadowBlur = 0; }
  if (act && an) an.getByteFrequencyData(fd);
  x.strokeStyle = cA; x.lineWidth = 2.4; x.beginPath();
  for (let i = 0; i < 64; i++) {
    const a = i / 64 * TAU + Q, b = i < 32 ? i : 63 - i, v = act && fd ? fd[b] / 255 : 0;
    const h = 2.5 + v * v * 30, ca = Math.cos(a), sa = Math.sin(a);
    x.moveTo(c0 + ca * 23, c0 + sa * 23); x.lineTo(c0 + ca * (23 + h), c0 + sa * (23 + h));
  }
  x.stroke();
  x.beginPath(); x.arc(c0, c0, 16, 0, TAU); x.strokeStyle = cA; x.lineWidth = 1.2; x.stroke();
  x.fillStyle = '#ffffffc0'; x.font = '700 13px ui-monospace,Menlo,monospace'; x.textAlign = 'center';
  x.fillText(cur >= 0 ? pad(cur + 1) : '--', c0, c0 + 4.5);
}

function tick(now) {
  requestAnimationFrame(tick);
  const t = tracks[cur] || (S.mix ? tracks[0] : null);
  const play = st === 'play' || st === 'dub';
  const hasW = !!wavePk();
  let sec = 0, p = 0;
  if (st === 'rec') { sec = recLen / sr; p = sec / MAX; }
  else if (dRec && st === 'idle') { sec = dLen / sr; p = (sec % 60) / 60; }
  else if (t) {
    const dur = t.bufL.length / sr;
    sec = play ? (curPlaySec() % dur) : dur;
    p = play ? (sec / dur) : 0;
  }
  if (play) spin += 0.4;
  if (dRec) { const ds = dLen / sr; $('#drt').textContent = pad(ds / 60 | 0) + ':' + pad(ds % 60 | 0); }
  if (st === 'dub' && dubDirty && tracks[cur] && now - dubPkT > 220) {
    dubPkT = now; dubDirty = 0;
    tracks[cur].pk = peaksStereo(tracks[cur].bufL, tracks[cur].bufR, 160);
  }
  if (dRec && st === 'idle') {
    LC.st = 'D-REC'; LC.md = ''; cA = TH[S.theme].rec;
  } else {
    LC.st = { idle: tracks.length ? 'STANDBY' : 'READY', rec: 'REC', play: S.mix && tracks.length > 1 ? 'MIX' : 'PLAY', dub: EDN[S.ed] }[st];
    LC.md = dRec ? 'REC' : (st === 'dub' ? '' : EDS[S.ed]);
    cA = st === 'rec' ? TH[S.theme].rec : st === 'dub' ? TH[S.theme].dub : ACC;
  }
  LC.tm = hasW ? (pad(sec / 60 | 0) + ':' + pad(sec % 60 | 0)) : (pad(sec / 60 | 0) + ':' + pad(sec % 60 | 0) + ':' + pad(sec * 100 % 100 | 0));
  if (now - lastLcdT > 45) {
    const k = [LC.st, LC.md, LC.tm, S.ed, hasW ? 1 : 0, play && t ? (p * LW | 0) : -1, (st === 'rec' || (dRec && st === 'idle')) ? lvi : -1, st === 'dub' ? dubPkT : 0, cA, cur, tracks.length, S.mix, dRec].join('|');
    if (k !== lk) { lk = k; lastLcdT = now; lcd(); }
  }
  $('#pl').classList.toggle('metro-on', !!S.met);
  disc(p, play || st === 'rec' || dRec || recPlayId >= 0);
}

/* ---------- UI & FX ANNEAU VOLUME ---------- */
const gvFx = () => !S.fxm ? S.pre / NP : S.fxw;

function svFx(v) {
  if (!S.fxm) {
    const i = Math.round(v * NP);
    if (i !== S.pre) { S.pre = i; rebuildFx(); scheduleSaveSettings(); vib(10); say('FX • ' + PRE[S.pre]); }
  } else {
    S.fxw = v; applyFx(); scheduleSaveSettings();
  }
}

function ui() {
  if (micG) micG.gain.setTargetAtTime(S.mic * 1.25, ctx.currentTime, 0.015);
  if (monG) monG.gain.setTargetAtTime(S.mon ? 1 : 0, ctx.currentTime, 0.015);
  if (loopBus) loopBus.gain.setTargetAtTime(S.loop, ctx.currentTime, 0.015);
  if (anMic) anMic.gain.value = (st === 'rec' || st === 'dub' || dRec) ? 1 : 0;
  applyFx();

  $('#lc2').textContent = tracks.length ? pad(Math.max(0, cur) + 1) + '/' + pad(tracks.length) : '00/00';
  [...$('#lled').querySelectorAll('button')].forEach((b, i) => {
    const k = tracks[i];
    b.classList.toggle('on', !!k);
    b.classList.toggle('cur', !!k && i === cur);
    b.classList.toggle('mut', !!(k && k.m));
  });
  const more = $('#lmore');
  if (more) more.textContent = tracks.length > 8 ? ('+' + (tracks.length - 8)) : '';

  $('#bn').textContent = Math.round(S.bpm);
  $('#mtr').classList.toggle('on', !!S.met);
  if (!S.met) [...$('#mled').children].forEach(l => l.classList.remove('on'));

  $('#drec').classList.toggle('on', dRec);
  $('#drt').classList.toggle('on', dRec);
  if (!dRec) $('#drt').textContent = recs.length ? (recs.length + ' REC') : 'READY';

  $('#mx').classList.toggle('on', !!S.mix);
  $('#mx').textContent = S.mix ? 'MIX' : 'SOLO';
  $('#pr').classList.toggle('on', !!S.playRec);
  $('#prl').innerHTML = S.playRec ? 'REC+PLAY<br>ON' : 'REC+PLAY<br>OFF';

  $('#kh').setAttribute('transform', `rotate(${gvFx() * 270 - 135})`);
  $('#fvl').setAttribute('stroke-dasharray', `${(S.fxw * 245).toFixed(1)} 327`);
  $('#fx').classList.toggle('off', !S.fxOn);
  $('#fx').classList.toggle('vol', !!S.fxm);
  $('#fo').classList.toggle('on', !!S.fxOn);
  $('#fos').textContent = S.fxOn ? 'ON' : 'OFF';
  $('#fxl').textContent = S.fxm ? ('VOL ' + Math.round(S.fxw * 100) + '%') : 'PRESET';
  $('#fxl').classList.toggle('on', !!S.fxm && !!S.fxOn);
  $('#pn').textContent = PRE[S.pre];
  [...$('#sc').querySelectorAll('span')].forEach((s, i) => s.classList.toggle('on', i === S.pre));
  $('#mk').style.top = P((1 - S.pre / NP) * 93);
  $('#pn').style.opacity = $('#sc').style.opacity = (S.fxm || !S.fxOn) ? 0.38 : 1;

  $('#lv i').style.height = S.loop * 100 + '%';
  $('#mv i').style.width = Math.max(7, S.mic * 100) + '%';
  $('#mvl').textContent = 'MIC VOLUME ' + Math.round(S.mic * 100) + '%';
  $('#mo').textContent = 'Retour casque : ' + (S.mon ? 'ON' : 'OFF');
  $('#sn').textContent = 'Tempo auto & Sync : ' + (S.snap ? 'ON' : 'OFF');

  const lt = tracks.length + ' LOOP' + (tracks.length > 1 ? 'S' : '');
  const rt = recs.length ? (' • ' + recs.length + ' REC') : '';
  $('#tcn').textContent = lt + rt;
  if (Date.now() >= sayLock) {
    $('#msg').textContent = '• ' + (micSrc ? `HD ${fmtSr(sr)} ST • READY` : 'HD STEREO • TAP DISC TO ENABLE');
  }
}

function rl() {
  $('#ls').innerHTML = tracks.map((k, i) => `<div class="it${i === cur ? ' on' : ''}" data-i="${i}">
    <div class="r1"><input class="nm" data-a="n" value="${esc(k.name)}"><span class="du">${(k.bufL.length / (k.sr || sr)).toFixed(1)}s</span></div>
    <div class="meta"><span>${fmtDate(k.ts)}</span><span class="hdtag">${fmtSr(k.sr)} ${k.stereo ? 'ST' : 'HD'}</span></div>
    <canvas class="mini" data-t="l" data-c="${i}"></canvas>
    <div class="r2"><button data-a="p">▶</button><button data-a="m" class="${k.m ? 'mu' : ''}">${k.m ? 'MUET' : 'MUTE'}</button><button data-a="w">WAV</button><button data-a="x">✕</button></div>
  </div>`).join('') || '<p class="note">Aucune loop enregistrée sur cet appareil.</p>';

  $('#rs').innerHTML = recs.map((r, i) => {
    const pl = recPlayId === r.id;
    return `<div class="it rc${pl ? ' playing' : ''}" data-i="${i}">
      <div class="r1"><span class="tag">REC</span><input class="nm" data-a="n" value="${esc(r.name)}"><span class="du">${(r.bufL.length / (r.sr || sr)).toFixed(1)}s</span></div>
      <div class="meta"><span>${fmtDate(r.ts)}</span><span class="hdtag">${fmtSr(r.sr)} ${r.stereo ? 'ST' : 'HD'}</span></div>
      <canvas class="mini" data-t="r" data-c="${i}"></canvas>
      <div class="r2"><button data-a="p" class="${pl ? 'mu' : ''}">${pl ? '■' : '▶'}</button><button data-a="l">→ LOOP</button><button data-a="w">WAV</button><button data-a="x">✕</button></div>
    </div>`;
  }).join('') || '<p class="note">Aucun enregistrement audio direct sur cet appareil.</p>';

  document.querySelectorAll('canvas.mini').forEach(c => {
    const isR = c.dataset.t === 'r', arr = isR ? recs : tracks, item = arr[c.dataset.c];
    if (item) drawPk(c, item.pk, isR ? TH[S.theme].rec : ACC);
  });
}

function drawPk(c, pk, col) {
  const W = c.clientWidth * 2, H = c.clientHeight * 2;
  if (!W || !H) return;
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const x = c.getContext('2d'), bw = W / pk.length;
  x.clearRect(0, 0, W, H); x.fillStyle = col || ACC;
  for (let i = 0; i < pk.length; i++) {
    const h = Math.max(2, pk[i] * H * 0.9);
    x.fillRect(i * bw, (H - h) / 2, Math.max(1, bw * 0.6), h);
  }
}

function say(t) {
  $('#msg').textContent = '• ' + t;
  sayLock = Date.now() + 2200;
  clearTimeout(mtTimer);
  mtTimer = setTimeout(() => { sayLock = 0; ui(); }, 2200);
}

/* ---------- SAUVEGARDE MÉMOIRE DU TÉLÉPHONE (IndexedDB) ---------- */
function dbOpen() {
  return new Promise(r => {
    try {
      const q = indexedDB.open('guilty-loops', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('s');
      q.onsuccess = () => r(DB = q.result);
      q.onerror = () => r(null);
    } catch (e) { r(null); }
  });
}
const os = m => DB.transaction('s', m).objectStore('s');
function dbPut(k, v) { if (DB) try { os('readwrite').put(v, k); } catch (e) {} }

const saveTrack = k => dbPut('t' + k.id, { id: k.id, name: k.name, m: k.m, sr: k.sr || sr, ts: k.ts || Date.now(), stereo: !!k.stereo, bufL: k.bufL, bufR: k.bufR });
const saveRec = r => dbPut('r' + r.id, { id: r.id, name: r.name, sr: r.sr || sr, ts: r.ts || Date.now(), stereo: !!r.stereo, bufL: r.bufL, bufR: r.bufR });
const saveMeta = () => dbPut('meta', { order: tracks.map(k => k.id), recOrder: recs.map(r => r.id), bpm: S.bpm, nid, rid, sr, mix: S.mix });
const saveAll = () => { tracks.forEach(saveTrack); recs.forEach(saveRec); saveMeta(); saveSettingsNow(); };
function wipeDb() { if (DB) try { os('readwrite').clear(); } catch (e) {} }

async function restore() {
  if (!(await dbOpen())) return;
  const get = k => new Promise(r => {
    const q = os('readonly').get(k);
    q.onsuccess = () => r(q.result);
    q.onerror = () => r(null);
  });

  /* Restaure aussi les paramètres depuis IndexedDB si localStorage a été vidé */
  const savedSet = await get('settings');
  if (savedSet && !localStorage.getItem(SETTINGS_KEY)) {
    Object.assign(S, savedSet, { fxOn: 0, mon: 0, playRec: 0 });
    applyTheme(S.theme, true);
  }

  const m = await get('meta');
  if (m) {
    const a = [];
    if (m.order) for (const id of m.order) {
      const d = await get('t' + id);
      if (d && (d.bufL || d.buf)) {
        const L = d.bufL || d.buf, R = d.bufR || L.slice();
        a.push({ id: d.id, name: d.name, m: d.m | 0, sr: d.sr || m.sr || 48000, ts: d.ts || Date.now(), stereo: !!d.stereo, bufL: L, bufR: R, ab: null, pk: peaksStereo(L, R, 160) });
      }
    }
    const b = [];
    if (m.recOrder) for (const id of m.recOrder) {
      const d = await get('r' + id);
      if (d && (d.bufL || d.buf)) {
        const L = d.bufL || d.buf, R = d.bufR || L.slice();
        b.push({ id: d.id, name: d.name, sr: d.sr || m.sr || 48000, ts: d.ts || Date.now(), stereo: !!d.stereo, bufL: L, bufR: R, pk: peaksStereo(L, R, 160) });
      }
    }
    tracks = a; recs = b; cur = a.length ? 0 : -1;
    if (m.bpm) S.bpm = m.bpm;
    if (m.mix !== undefined) S.mix = m.mix;
    nid = Math.max(...a.map(k => k.id), m.nid || 0, 0) + 1;
    rid = Math.max(...b.map(r => r.id), m.rid || 0, 0) + 1;
    if (a.length || b.length) say('SESSION RESTAURÉE');
  }

  S.playRec = 0;
  updateStorageInfo();
  ui(); rl();
}

function clearAll() {
  stopRecPlay(); stopLoops();
  if (dRec) setCap(false);
  tracks = []; recs = []; cur = -1; st = 'idle'; dRec = false; dL = []; dR = []; dLen = 0; U = null;
  wipeDb();
  saveSettingsNow();
  updateStorageInfo();
  ui(); rl();
  say('MÉMOIRE EFFACÉE');
}

/* ---------- EXPORT / IMPORT HD STÉRÉO ---------- */
function wavStereo(L, R, r) {
  const n = L.length, b = new DataView(new ArrayBuffer(44 + n * 4));
  const w = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); b.setUint32(4, 36 + n * 4, true); w(8, 'WAVEfmt ');
  b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 2, true);
  b.setUint32(24, r, true); b.setUint32(28, r * 4, true);
  b.setUint16(32, 4, true); b.setUint16(34, 16, true);
  w(36, 'data'); b.setUint32(40, n * 4, true);
  let p = 44;
  for (let i = 0; i < n; i++) {
    const d1 = (Math.random() - Math.random()) / 65536;
    const sL = Math.max(-1, Math.min(1, L[i] + d1));
    const sR = Math.max(-1, Math.min(1, R[i] + d1));
    b.setInt16(p, sL < 0 ? sL * 32768 : sL * 32767, true); p += 2;
    b.setInt16(p, sR < 0 ? sR * 32768 : sR * 32767, true); p += 2;
  }
  return new Blob([b], { type: 'audio/wav' });
}

async function save(b, n) {
  try {
    const f = new File([b], n, { type: b.type });
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      await navigator.share({ files: [f], title: n });
      return;
    }
  } catch (e) {}
  const a = document.createElement('a'), u = URL.createObjectURL(b);
  a.href = u; a.download = n; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 8000);
}

async function renderWav(bufL, bufR, name, useFx) {
  boot();
  if (useFx && S.fxOn && S.pre > 0) {
    say('EXPORT WAV STÉRÉO…');
    const L = bufL.length, oc = new OfflineAudioContext(2, L, sr), sb = oc.createBuffer(2, L, sr), srcN = oc.createBufferSource();
    sb.copyToChannel(bufL, 0); sb.copyToChannel(bufR, 1); srcN.buffer = sb;
    const fxN = mkFx(oc, S.pre, S.fxw), lim = oc.createDynamicsCompressor();
    lim.threshold.value = -1.5; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.12;
    srcN.connect(fxN.i); fxN.o.connect(lim); lim.connect(oc.destination); srcN.start();
    const res = await oc.startRendering();
    save(wavStereo(res.getChannelData(0), res.getChannelData(1), sr), name + '.wav');
  } else {
    save(wavStereo(bufL, bufR, sr), name + '.wav');
  }
}

async function expW() {
  const list = (S.mix ? tracks : [tracks[cur]]).filter(k => k && !k.m);
  if (!list.length) return say('AUCUNE LOOP');
  const L = Math.max(...list.map(k => k.bufL.length)), oL = new Float32Array(L), oR = new Float32Array(L), g = 1 / Math.sqrt(list.length);
  for (const k of list) {
    const a = k.bufL, b = k.bufR, n = a.length;
    for (let i = 0; i < L; i++) { oL[i] = Math.tanh(oL[i] + a[i % n] * g); oR[i] = Math.tanh(oR[i] + b[i % n] * g); }
  }
  renderWav(oL, oR, list.length > 1 ? 'guilty-mix-hd' : list[0].name, true);
}

const enc = f => {
  const i = new Int16Array(f.length);
  for (let k = 0; k < f.length; k++) i[k] = Math.max(-1, Math.min(1, f[k])) * 32767;
  const u = new Uint8Array(i.buffer);
  let s = '';
  for (let k = 0; k < u.length; k += 8192) s += String.fromCharCode.apply(null, u.subarray(k, k + 8192));
  return btoa(s);
};

const dec = s => {
  const b = atob(s), u = new Uint8Array(b.length);
  for (let k = 0; k < b.length; k++) u[k] = b.charCodeAt(k);
  const i = new Int16Array(u.buffer), f = new Float32Array(i.length);
  for (let k = 0; k < i.length; k++) f[k] = i[k] / 32767;
  return f;
};

function expP() {
  if (!tracks.length && !recs.length) return say('AUCUN PROJET');
  const ser = x => ({ n: x.name, m: x.m | 0, ts: x.ts || Date.now(), st: x.stereo ? 1 : 0, pL: enc(x.bufL), pR: x.stereo ? enc(x.bufR) : undefined });
  save(new Blob([JSON.stringify({ v: 4, group: 'Guilty Production', sr, bpm: S.bpm, t: tracks.map(ser), r: recs.map(ser) })], { type: 'application/json' }), 'guilty-loops-hd.json');
}

async function impP(f) {
  try {
    const j = JSON.parse(await f.text()); boot(); await ctx.resume(); stopRecPlay(); stopLoops();
    const parse = x => {
      const L = resamp(dec(x.pL || x.p), j.sr || sr, sr);
      const R = x.pR ? resamp(dec(x.pR), j.sr || sr, sr) : L.slice();
      return { L, R, stereo: !!x.st };
    };
    tracks = (j.t || j.loops || []).map(x => { const { L, R, stereo } = parse(x); return { id: nid++, name: x.n || 'LOOP', m: x.m | 0, sr, ts: x.ts || Date.now(), stereo, bufL: L, bufR: R, ab: makeAudioBuf(L, R), pk: peaksStereo(L, R, 160) }; });
    recs = (j.r || []).map(x => { const { L, R, stereo } = parse(x); return { id: rid++, name: x.n || 'REC', sr, ts: x.ts || Date.now(), stereo, bufL: L, bufR: R, pk: peaksStereo(L, R, 160) }; });
    S.bpm = j.bpm || S.bpm; cur = tracks.length ? 0 : -1; st = 'idle'; U = null;
    wipeDb(); saveAll(); updateStorageInfo(); ui(); rl(); say('PROJET IMPORTÉ');
  } catch (e) { say('IMPORT INVALIDE'); }
}

/* ---------- THÈME ---------- */
function applyTheme(n, skipSave) {
  if (!TH[n]) n = 'dark-walkman';
  S.theme = n;
  const T = TH[n], R = document.documentElement.style;
  ACC = T.ac;
  for (const k in T) R.setProperty('--' + k, T[k]);
  R.setProperty('--fill', T.ac);
  document.querySelector('meta[name=theme-color]').content = T.bg;
  document.body.setAttribute('data-theme', n);
  document.querySelectorAll('[data-theme]').forEach(b => b.classList.toggle('on', b.dataset.theme === n));
  if (!skipSave) saveSettingsNow();
  ui();
}

/* ---------- COMMANDES ---------- */
function openDr(s) { $(s).classList.add('open'); }
function closeDr() { document.querySelectorAll('.dr').forEach(d => d.classList.remove('open')); }

PRE.forEach((_, i) => $('#sc').insertAdjacentHTML('beforeend', `<span>${pad(i + 1)}</span>`));
for (let i = 0; i < 8; i++) $('#lled').insertAdjacentHTML('beforeend', `<button data-l="${i}" aria-label="Loop ${i + 1}"></button>`);
$('#lled').insertAdjacentHTML('beforeend', '<span id="lmore"></span>');

$('#lled').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  const i = +b.dataset.l;
  if (i < tracks.length) {
    if (st === 'dub') endDub();
    cur = i; vib(10); say(tracks[i].name);
    if (st === 'play' && !S.mix) startLoops(0);
    ui(); rl();
  }
};

function sl(el, vert, set) {
  const f = e => {
    const r = el.getBoundingClientRect();
    set(Math.max(0, Math.min(1, vert ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width)));
    scheduleSaveSettings();
    ui();
  };
  el.onpointerdown = e => { el.setPointerCapture(e.pointerId); f(e); el.onpointermove = f; };
  el.onpointerup = el.onpointercancel = () => { el.onpointermove = null; };
}
sl($('#mv'), 0, v => { S.mic = v; });
sl($('#lv'), 1, v => { S.loop = v; });

const togFxMode = () => { S.fxm ^= 1; vib(10); say(S.fxm ? ('FX VOLUME ' + Math.round(S.fxw * 100) + '%') : ('FX PRESET • ' + PRE[S.pre])); ui(); };
const kn = $('#fx');
kn.onpointerdown = e => { kn.setPointerCapture(e.pointerId); fg = { y: e.clientY, v: gvFx(), mv: 0 }; };
kn.onpointermove = e => {
  if (!fg) return;
  const d = fg.y - e.clientY;
  fg.mv = Math.max(fg.mv, Math.abs(d));
  if (fg.mv > 6) { svFx(Math.max(0, Math.min(1, fg.v + d / 150))); ui(); }
};
kn.onpointerup = () => { if (fg && fg.mv <= 6) togFxMode(); fg = null; };
kn.onpointercancel = () => { fg = null; };

$('#fo').onclick = () => {
  S.fxOn ^= 1;
  if (S.fxOn && S.pre === 0) { S.pre = 1; rebuildFx(); saveSettingsNow(); }
  vib(20); applyFx(); say(S.fxOn ? 'FX ON • ' + PRE[S.pre] : 'FX OFF'); ui();
};

$('#mx').onclick = () => {
  S.mix ^= 1; vib(12); saveMeta(); saveSettingsNow();
  if (st === 'play') startLoops(curPlaySec());
  say(S.mix ? 'MODE MIX (MULTI-LOOPS)' : 'MODE SOLO (1 LOOP)'); ui();
};

$('#pr').onclick = () => {
  S.playRec ^= 1; vib(15);
  say(S.playRec ? 'REC+PLAY ON • LOOPS ACTIVES EN REC' : 'REC+PLAY OFF • REC SILENCIEUX'); ui();
};

$('#drec').onclick = toggleDirectRec;
$('#tp').onclick = tap;
$('#mtr').onclick = () => { S.met ^= 1; vib(15); S.met ? startMet() : stopMet(); ui(); };

const bpEl = $('#bp'); let bg = null;
bpEl.onpointerdown = e => { bpEl.setPointerCapture(e.pointerId); bg = { y: e.clientY, b: S.bpm, mv: 0 }; };
bpEl.onpointermove = e => {
  if (!bg) return;
  const d = bg.y - e.clientY; bg.mv = Math.max(bg.mv, Math.abs(d));
  if (bg.mv > 6) {
    const nb = Math.max(40, Math.min(260, Math.round(bg.b + d / 3)));
    if (nb !== S.bpm) { S.bpm = nb; scheduleSaveSettings(); if (S.met) startMet(); ui(); }
  }
};
bpEl.onpointerup = () => { if (bg && bg.mv <= 6) { S.met ^= 1; vib(15); S.met ? startMet() : stopMet(); ui(); } bg = null; };
bpEl.onpointercancel = () => { bg = null; };

let stopTimer = 0; const sb = $('#bs');
sb.onpointerdown = () => { stopTimer = setTimeout(() => { stopTimer = 0; clr(); }, 700); };
sb.onpointerup = () => { if (stopTimer) { clearTimeout(stopTimer); stopTimer = 0; stop(); } };
sb.onpointerleave = sb.onpointercancel = () => { clearTimeout(stopTimer); stopTimer = 0; };

$('#bu').onclick = undo;
$('#bw').onclick = newLoop;
$('#tl').onclick = () => { rl(); openDr('#dt'); };
$('#mb').onclick = () => { refreshInputs(); updateStorageInfo(); openDr('#dm'); };
document.querySelectorAll('.bd,.cx').forEach(b => { b.onclick = closeDr; });
document.querySelectorAll('[data-theme]').forEach(b => { b.onclick = () => { applyTheme(b.dataset.theme); vib(12); }; });

$('#ain').onchange = async e => {
  S.devId = e.target.value; saveSettingsNow();
  if (micSrc) await getMic(true); else say('ENTRÉE AUDIO SAUVEGARDÉE');
};
$('#arf').onclick = async () => { await refreshInputs(); say('ENTRÉES ACTUALISÉES'); };
if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
  navigator.mediaDevices.addEventListener('devicechange', refreshInputs);
}

$('#mo').onclick = () => { S.mon ^= 1; ui(); };
$('#sn').onclick = () => { S.snap ^= 1; saveSettingsNow(); ui(); };
$('#ca').onclick = () => { if (confirm('Effacer toutes les loops et enregistrements de ce téléphone ?')) { clearAll(); closeDr(); } };
$('#ew').onclick = expW;
$('#ep').onclick = expP;
$('#ip').onclick = () => $('#fi').click();
$('#fi').onchange = e => { const f = e.target.files[0]; f && impP(f); e.target.value = ''; };

$('#ls').onclick = e => {
  const r = e.target.closest('.it'); if (!r) return;
  const i = +r.dataset.i, a = e.target.dataset.a; if (a === 'n') return;
  boot(); ctx.resume(); stopRecPlay();
  if (a === 'p') { if (st === 'dub') endDub(); cur = i; st = 'play'; startLoops(0); if (S.met) startMet(); }
  else if (a === 'm') { tracks[i].m ^= 1; saveTrack(tracks[i]); refreshLoopGains(); }
  else if (a === 'w') { renderWav(tracks[i].bufL, tracks[i].bufR, tracks[i].name, true); }
  else if (a === 'x') { removeAt(i); }
  else { if (st === 'dub') endDub(); cur = i; if (st === 'play') startLoops(0); }
  ui(); rl();
};
$('#ls').onchange = e => {
  if (e.target.dataset.a === 'n') {
    const k = tracks[+e.target.closest('.it').dataset.i];
    k.name = e.target.value; saveTrack(k);
  }
};

$('#rs').onclick = e => {
  const r = e.target.closest('.it'); if (!r) return;
  const i = +r.dataset.i, a = e.target.dataset.a; if (a === 'n') return;
  if (a === 'p') playRecItem(i);
  else if (a === 'l') recToLoop(i);
  else if (a === 'w') renderWav(recs[i].bufL, recs[i].bufR, recs[i].name, false);
  else if (a === 'x') removeRecAt(i);
};
$('#rs').onchange = e => {
  if (e.target.dataset.a === 'n') {
    const r = recs[+e.target.closest('.it').dataset.i];
    r.name = e.target.value; saveRec(r);
  }
};

const dp = $('#pl'); let jg = null;
dp.onpointerdown = e => {
  dp.setPointerCapture(e.pointerId);
  const r = dp.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  jg = { cx, cy, a: Math.atan2(e.clientY - cy, e.clientX - cx), acc: 0, t: Date.now(), x: e.clientX, y: e.clientY, mv: 0 };
};
dp.onpointermove = e => {
  if (!jg) return;
  const a = Math.atan2(e.clientY - jg.cy, e.clientX - jg.cx);
  let d = a - jg.a; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
  jg.a = a; jg.mv += Math.hypot(e.clientX - jg.x, e.clientY - jg.y); jg.x = e.clientX; jg.y = e.clientY;
  if (jg.mv < 8) return;
  jg.acc += d; ja += d * 57.3;
  if (Math.abs(jg.acc) > 0.75) {
    S.ed = (S.ed + (jg.acc > 0 ? 1 : 2)) % 3;
    jg.acc = 0; vib(15); saveSettingsNow(); say('MODE • ' + EDN[S.ed]); ui();
  }
};
dp.onpointerup = () => { if (jg && jg.mv < 8 && Date.now() - jg.t < 450) press(); jg = null; };
dp.onpointercancel = () => { jg = null; };

document.oncontextmenu = e => e.preventDefault();
document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx && ctx.state !== 'running') ctx.resume(); });

/* ---------- INITIALISATION ---------- */
loadSettings();
applyTheme(S.theme, true);
requestPhonePersistence();
restore().then(() => { ui(); rl(); });
ui();
tick(0);
