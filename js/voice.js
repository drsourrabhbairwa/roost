// Voice notes: record with MediaRecorder, show a live level meter, play back from memory.
// Audio is encrypted in the browser before upload; nothing is written to disk.

export function pickMime() {
  if (typeof MediaRecorder === "undefined") return "";
  return ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"].find((m) => MediaRecorder.isTypeSupported(m)) || "";
}

export class Recorder {
  constructor() { this.stream = null; this.rec = null; this.chunks = []; this.t0 = 0; this.raf = 0; this.timer = 0; this.ctx = null; }

  async start({ maxMs = 45_000, onLevel, onTick, onLimit } = {}) {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
    });
    const mime = pickMime();
    this.rec = new MediaRecorder(this.stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 24_000 });
    this.mime = (this.rec.mimeType || mime || "audio/webm").split(";")[0];
    this.chunks = [];
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start(250);
    this.t0 = Date.now();

    // level meter
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC && onLevel) {
      this.ctx = new AC();
      const src = this.ctx.createMediaStreamSource(this.stream);
      const an = this.ctx.createAnalyser(); an.fftSize = 256; src.connect(an);
      const buf = new Uint8Array(an.fftSize);
      const loop = () => {
        an.getByteTimeDomainData(buf);
        let sum = 0; for (const v of buf) { const d = (v - 128) / 128; sum += d * d; }
        onLevel(Math.min(1, Math.sqrt(sum / buf.length) * 3.2));
        this.raf = requestAnimationFrame(loop);
      };
      loop();
    }
    this.timer = setInterval(() => {
      const el = Date.now() - this.t0;
      onTick?.(el);
      if (el >= maxMs) onLimit?.();
    }, 200);
  }

  #cleanup() {
    cancelAnimationFrame(this.raf); clearInterval(this.timer);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => {});
    this.stream = this.ctx = null;
  }

  /** Stop and return { blob, mime, dur } (dur in seconds). */
  stop() {
    return new Promise((resolve) => {
      const dur = Math.max(1, Math.round((Date.now() - this.t0) / 1000));
      this.rec.onstop = () => {
        this.#cleanup();
        resolve({ blob: new Blob(this.chunks, { type: this.mime }), mime: this.mime, dur });
      };
      this.rec.state !== "inactive" ? this.rec.stop() : this.rec.onstop();
    });
  }

  cancel() {
    try { if (this.rec && this.rec.state !== "inactive") { this.rec.onstop = null; this.rec.stop(); } } catch { /* already stopped */ }
    this.#cleanup();
    this.chunks = [];
  }
}

/** One shared player so only one voice note plays at a time. */
let current = null;
export function playVoice(url, { onProgress, onEnd }) {
  if (current) current.stop();
  const a = new Audio(url);
  const handle = {
    stop() { a.pause(); a.currentTime = 0; onEnd?.(); if (current === handle) current = null; },
    pause() { a.pause(); },
    resume() { a.play(); },
    get paused() { return a.paused; },
  };
  a.addEventListener("timeupdate", () => onProgress?.(a.duration && isFinite(a.duration) ? a.currentTime / a.duration : 0, a.currentTime));
  a.addEventListener("ended", () => { onEnd?.(); if (current === handle) current = null; });
  current = handle;
  a.play().catch(() => handle.stop());
  return handle;
}
export const stopVoice = () => current?.stop();
