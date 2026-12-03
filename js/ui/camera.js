// Live camera capture. THE ONLY WAY TO ATTACH A PHOTO. There is deliberately no file picker,
// no gallery access and no <input type="file"> anywhere in Roost: you can only send a picture
// you take right now. Frames are re-encoded from a canvas, so no EXIF/GPS data survives.
import { h, key, toast } from "./dom.js";

const MAX_EDGE = 1024;
const QUALITY = 0.72;

/** Opens the camera. Resolves with { blob, w, h, mime } after the user sends, or null. */
export function openCamera(host) {
  return new Promise((resolve) => {
    let stream = null;
    let facing = "user";
    let shot = null; // { blob, url, w, h }

    const video = h("video", { class: "cam-video", playsinline: true, muted: true, autoplay: true });
    const still = h("img", { class: "cam-still", alt: "Captured photo", draggable: "false" });
    const hint = h("div", { class: "cam-hint" }, "Starting camera…");
    const frame = h("div", { class: "cam-frame" }, video, still, h("span", { class: "corner tl" }), h("span", { class: "corner tr" }), h("span", { class: "corner bl" }), h("span", { class: "corner br" }), hint);

    const closeK = key({ ic: "x", kind: "cream", round: true, title: "Close camera", onClick: () => finish(null) });
    const flipK = key({ ic: "flip", kind: "cream", round: true, title: "Switch camera", onClick: () => { facing = facing === "user" ? "environment" : "user"; startStream(); } });
    const shutter = key({ ic: "camera", kind: "coral", round: true, cls: "big", title: "Take photo", onClick: capture });
    const retakeK = key({ label: "Retake", kind: "cream", onClick: retake });
    const sendK = key({ label: "Send", ic: "send", kind: "coral", onClick: () => finish(shot) });

    const liveBar = h("div", { class: "cam-bar live" }, closeK, shutter, flipK);
    const reviewBar = h("div", { class: "cam-bar review" }, retakeK, sendK);
    const root = h("div", { class: "cam", role: "dialog", "aria-modal": "true", "aria-label": "Camera" }, frame, liveBar, reviewBar, h("p", { class: "cam-note" }, "Live camera only. Photos can't be picked from your gallery."));
    root.dataset.mode = "live";
    host.append(root);

    async function startStream() {
      stopStream();
      hint.textContent = "Starting camera…"; hint.hidden = false;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false });
        video.srcObject = stream;
        video.classList.toggle("mirror", facing === "user");
        await video.play().catch(() => {});
        hint.hidden = true;
      } catch (e) {
        hint.hidden = false;
        hint.textContent = e?.name === "NotAllowedError" ? "Camera access is blocked. Allow it in your browser settings." : "No camera available.";
        toast(hint.textContent, { kind: "error" });
      }
    }
    function stopStream() { stream?.getTracks().forEach((t) => t.stop()); stream = null; }

    function capture() {
      if (!video.videoWidth) return;
      const scale = Math.min(1, MAX_EDGE / Math.max(video.videoWidth, video.videoHeight));
      const w = Math.round(video.videoWidth * scale), hh = Math.round(video.videoHeight * scale);
      const c = document.createElement("canvas"); c.width = w; c.height = hh;
      const ctx = c.getContext("2d");
      if (facing === "user") { ctx.translate(w, 0); ctx.scale(-1, 1); } // match the mirrored preview
      ctx.drawImage(video, 0, 0, w, hh);
      c.toBlob((blob) => {
        if (!blob) return toast("Couldn't capture the photo.", { kind: "error" });
        shot = { blob, url: URL.createObjectURL(blob), w, h: hh, mime: "image/jpeg" };
        still.src = shot.url;
        root.dataset.mode = "review";
        frame.classList.add("flash");
        setTimeout(() => frame.classList.remove("flash"), 250);
        stopStream();
      }, "image/jpeg", QUALITY);
    }

    function retake() {
      if (shot) URL.revokeObjectURL(shot.url);
      shot = null; still.removeAttribute("src");
      root.dataset.mode = "live";
      startStream();
    }

    function finish(result) {
      stopStream();
      if (result) { /* caller owns result.blob; preview URL no longer needed */ URL.revokeObjectURL(result.url); }
      else if (shot) URL.revokeObjectURL(shot.url);
      document.removeEventListener("keydown", onKey);
      root.remove();
      resolve(result ? { blob: result.blob, w: result.w, h: result.h, mime: result.mime } : null);
    }
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); finish(null); } };
    document.addEventListener("keydown", onKey);

    startStream();
  });
}
