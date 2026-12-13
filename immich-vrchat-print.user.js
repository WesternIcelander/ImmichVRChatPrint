// ==UserScript==
// @name         Immich → VRChat Print
// @namespace    https://github.com/WesternIcelander/ImmichVRChatPrint
// @version      1.1.0
// @description  Adds a button to the Immich asset viewer that uploads the open image to VRChat as a print, filling in world and capture time from VRCX/VRChat screenshot metadata.
// @author       WesternIcelander
// @license      MIT
// @homepageURL  https://github.com/WesternIcelander/ImmichVRChatPrint
// @supportURL   https://github.com/WesternIcelander/ImmichVRChatPrint/issues
// @updateURL    https://raw.githubusercontent.com/WesternIcelander/ImmichVRChatPrint/main/immich-vrchat-print.user.js
// @downloadURL  https://raw.githubusercontent.com/WesternIcelander/ImmichVRChatPrint/main/immich-vrchat-print.user.js
// Placeholder: add your own Immich address as a "user match" in your userscript manager (see README).
// @match        https://immich.example.com/*
// @grant        GM_xmlhttpRequest
// @connect      vrchat.com
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const VRCHAT_PRINTS_URL = 'https://vrchat.com/api/1/prints';
  const BUTTON_ID = 'vrc-print-btn';
  // mdi "printer" icon
  const PRINTER_ICON =
    'M18,3H6V7H18M19,12A1,1 0 0,1 18,11A1,1 0 0,1 19,10A1,1 0 0,1 20,11A1,1 0 0,1 19,12M16,19H8V14H16M19,8H5A3,3 0 0,0 2,11V17H6V21H18V17H22V11A3,3 0 0,0 19,8Z';

  // ---------------------------------------------------------------- page glue

  function currentAssetId() {
    // Matches /photos/<id>, /albums/<a>/photos/<id>, /people/<p>/photos/<id>, etc.
    const m = location.pathname.match(/\/photos\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    return m ? m[1] : null;
  }

  function makeButton() {
    const btn = document.createElement('button');
    btn.id = BUTTON_ID;
    btn.type = 'button';
    btn.title = 'Upload to VRChat as print';
    btn.setAttribute('aria-label', 'Upload to VRChat as print');
    btn.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="${PRINTER_ICON}"/></svg>`;
    Object.assign(btn.style, {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: '40px',
      height: '40px',
      borderRadius: '9999px',
      border: 'none',
      background: 'transparent',
      color: 'white',
      cursor: 'pointer',
      flexShrink: '0',
    });
    btn.addEventListener('mouseenter', () => (btn.style.background = 'rgba(255,255,255,0.15)'));
    btn.addEventListener('mouseleave', () => (btn.style.background = 'transparent'));
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = currentAssetId();
      if (id) startFlow(id, btn);
    });
    return btn;
  }

  function ensureButton() {
    const existing = document.getElementById(BUTTON_ID);
    const id = currentAssetId();
    if (!id) {
      existing?.remove();
      return;
    }
    // Immich 3.x asset viewer toolbar. If a future version renames it, fall back to a floating button.
    const bar = document.querySelector('[data-testid="asset-viewer-navbar-actions"]');
    if (bar) {
      if (existing && existing.parentElement === bar) return;
      existing?.remove();
      bar.prepend(makeButton());
    } else if (!existing) {
      const btn = makeButton();
      Object.assign(btn.style, {
        position: 'fixed',
        right: '16px',
        bottom: '16px',
        zIndex: '2147483646',
        background: 'rgba(0,0,0,0.6)',
      });
      btn.addEventListener('mouseleave', () => (btn.style.background = 'rgba(0,0,0,0.6)'));
      document.body.appendChild(btn);
    }
  }

  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      ensureButton();
    });
  }).observe(document.body, { childList: true, subtree: true });
  ensureButton();

  // ---------------------------------------------------------------- metadata

  /** Read tEXt / iTXt chunks from a PNG, stopping at the first IDAT. */
  function readPngTextChunks(buf) {
    const bytes = new Uint8Array(buf);
    const sig = [137, 80, 78, 71, 13, 10, 26, 10];
    if (bytes.length < 8 || sig.some((b, i) => bytes[i] !== b)) return {};
    const dv = new DataView(buf);
    const latin1 = new TextDecoder('latin1');
    const utf8 = new TextDecoder('utf-8');
    const out = {};
    let p = 8;
    while (p + 8 <= bytes.length) {
      const len = dv.getUint32(p);
      const type = latin1.decode(bytes.subarray(p + 4, p + 8));
      if (type === 'IDAT' || type === 'IEND') break;
      const data = bytes.subarray(p + 8, p + 8 + len);
      if (type === 'tEXt' || type === 'iTXt') {
        const nul = data.indexOf(0);
        if (nul > 0) {
          const key = latin1.decode(data.subarray(0, nul));
          let rest = data.subarray(nul + 1);
          if (type === 'iTXt') {
            const compressed = rest[0] !== 0;
            rest = rest.subarray(2); // compression flag + method
            rest = rest.subarray(rest.indexOf(0) + 1); // language tag
            rest = rest.subarray(rest.indexOf(0) + 1); // translated keyword
            if (!compressed) out[key] = utf8.decode(rest);
          } else {
            out[key] = latin1.decode(rest);
          }
        }
      }
      p += 12 + len;
    }
    return out;
  }

  /** VRCX writes JSON into the PNG "Description" text chunk; Immich surfaces it as exifInfo.description. */
  function parseVrcxDescription(text) {
    if (!text) return null;
    try {
      const j = JSON.parse(text);
      if (j && j.application === 'VRCX' && j.world) {
        return {
          source: 'VRCX',
          worldId: j.world.id || '',
          worldName: j.world.name || '',
          players: Array.isArray(j.players) ? j.players.map((p) => p.displayName) : [],
        };
      }
    } catch {
      // Older VRCX format: lfs|2|author:usr_x,Name|world:wrld_x:instance,World Name|...
      if (text.startsWith('lfs|')) {
        const world = text.split('|').find((s) => s.startsWith('world:'));
        if (world) {
          const body = world.slice(6);
          const comma = body.indexOf(',');
          const ids = comma >= 0 ? body.slice(0, comma) : body;
          return {
            source: 'VRCX (legacy)',
            worldId: ids.split(':')[0],
            worldName: comma >= 0 ? body.slice(comma + 1) : '',
            players: [],
          };
        }
      }
    }
    return null;
  }

  /** VRChat's own XMP block: <vrc:WorldID>, <vrc:WorldDisplayName>, <xmp:CreateDate>. */
  function parseVrchatXmp(xml) {
    if (!xml || !xml.includes('ns.vrchat.com')) return null;
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const get = (ns, name) => doc.getElementsByTagNameNS(ns, name)[0]?.textContent?.trim() || '';
    const VRC = 'http://ns.vrchat.com/vrc/1.0/';
    const XMP = 'http://ns.adobe.com/xap/1.0/';
    const worldId = get(VRC, 'WorldID');
    if (!worldId) return null;
    return {
      source: 'VRChat',
      worldId,
      worldName: get(VRC, 'WorldDisplayName'),
      createDate: get(XMP, 'CreateDate'),
      players: [],
    };
  }

  /** VRChat_2026-12-11_23-18-49.065_3840x2160.png → local wall-clock time string. */
  function timestampFromFilename(name) {
    const m = name && name.match(/VRChat_(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})/);
    return m ? `${m[1]}T${m[2]}:${m[3]}:${m[4]}` : null;
  }

  /** Format an instant as local wall-clock "YYYY-MM-DDTHH:MM:SS" (same convention VRCX uses for prints). */
  function toLocalWallClock(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return (
      `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
      `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    );
  }

  // ---------------------------------------------------------------- image

  // Print card layout, same as VRCX (Dotnet/ImageProcessing.cs): a white 2048x1440 card with the photo
  // area 1920x1080 at (64, 69). The user frames the image inside that photo area.
  const PRINT_W = 2048, PRINT_H = 1440, CONTENT_W = 1920, CONTENT_H = 1080, CONTENT_X = 64, CONTENT_Y = 69;
  const MAX_SOURCE_EDGE = 6000; // downscale huge photos once, to keep the editor responsive

  async function decodeImage(blob) {
    // createImageBitmap applies EXIF orientation, so phone portraits are detected as portrait.
    let bmp = await createImageBitmap(blob);
    const long = Math.max(bmp.width, bmp.height);
    if (long > MAX_SOURCE_EDGE) {
      const k = MAX_SOURCE_EDGE / long;
      const smaller = await createImageBitmap(blob, {
        resizeWidth: Math.round(bmp.width * k),
        resizeHeight: Math.round(bmp.height * k),
        resizeQuality: 'high',
      });
      bmp.close();
      bmp = smaller;
    }
    return bmp;
  }

  /**
   * Framing state for one print: rotation (clockwise degrees, multiple of 90), scale (photo-area px per
   * source px) and the image centre (cx, cy) in photo-area coordinates.
   */
  class PrintFrame {
    constructor(src) {
      this.src = src;
      this.bg = '#ffffff';
      this.autoRotated = src.height > src.width;
      this.rot = this.autoRotated ? 270 : 0; // portrait → rotate counter-clockwise, like VRCX
      this.mode = 'fit';
      this.fit();
    }

    get rw() { return this.rot % 180 ? this.src.height : this.src.width; }
    get rh() { return this.rot % 180 ? this.src.width : this.src.height; }
    get fitScale() { return Math.min(CONTENT_W / this.rw, CONTENT_H / this.rh); }
    get fillScale() { return Math.max(CONTENT_W / this.rw, CONTENT_H / this.rh); }
    get minScale() { return this.fitScale * 0.25; }
    get maxScale() { return Math.max(this.fillScale * 8, this.fitScale * 8); }

    fit() { this.mode = 'fit'; this.scale = this.fitScale; this.cx = CONTENT_W / 2; this.cy = CONTENT_H / 2; }
    fill() { this.mode = 'fill'; this.scale = this.fillScale; this.cx = CONTENT_W / 2; this.cy = CONTENT_H / 2; }

    rotate(deg) {
      this.rot = (((this.rot + deg) % 360) + 360) % 360;
      this.mode === 'fill' ? this.fill() : this.fit();
    }

    /** Zoom to `scale`, keeping photo-area point (ax, ay) fixed under the cursor. */
    zoomTo(scale, ax = CONTENT_W / 2, ay = CONTENT_H / 2) {
      const s = Math.min(this.maxScale, Math.max(this.minScale, scale));
      const r = s / this.scale;
      this.cx = ax - (ax - this.cx) * r;
      this.cy = ay - (ay - this.cy) * r;
      this.scale = s;
      this.mode = 'custom';
      this.clamp();
    }

    pan(dx, dy) {
      this.cx += dx;
      this.cy += dy;
      this.mode = 'custom';
      this.clamp();
    }

    /**
     * Per axis: if the image is larger than the photo area it must cover it (no accidental gaps);
     * if it is smaller it must stay inside it (letterboxed, but positionable).
     */
    clamp() {
      const axis = (c, size, area) => {
        const half = size / 2;
        const [lo, hi] = size >= area ? [area - half, half] : [half, area - half];
        return Math.min(hi, Math.max(lo, c));
      };
      this.cx = axis(this.cx, this.rw * this.scale, CONTENT_W);
      this.cy = axis(this.cy, this.rh * this.scale, CONTENT_H);
    }

    /** Draw the card at `k` output px per card px. `ghost` shows the cropped-off parts faintly (preview only). */
    draw(ctx, k, ghost = false) {
      const { src, scale } = this;
      const drawImage = () => {
        ctx.save();
        ctx.translate(CONTENT_X + this.cx, CONTENT_Y + this.cy);
        ctx.rotate((this.rot * Math.PI) / 180);
        ctx.drawImage(src, (-src.width * scale) / 2, (-src.height * scale) / 2, src.width * scale, src.height * scale);
        ctx.restore();
      };
      ctx.save();
      ctx.setTransform(k, 0, 0, k, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, PRINT_W, PRINT_H);
      if (ghost) {
        ctx.globalAlpha = 0.2;
        drawImage();
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = this.bg;
      ctx.fillRect(CONTENT_X, CONTENT_Y, CONTENT_W, CONTENT_H);
      ctx.beginPath();
      ctx.rect(CONTENT_X, CONTENT_Y, CONTENT_W, CONTENT_H);
      ctx.clip();
      drawImage();
      ctx.restore();
      if (ghost) {
        ctx.save();
        ctx.setTransform(k, 0, 0, k, 0, 0);
        ctx.strokeStyle = 'rgba(66,80,175,0.9)';
        ctx.lineWidth = 2 / k;
        ctx.strokeRect(CONTENT_X, CONTENT_Y, CONTENT_W, CONTENT_H);
        ctx.restore();
      }
    }

    /** Final 2048x1440 PNG. */
    toPng() {
      const c = document.createElement('canvas');
      c.width = PRINT_W;
      c.height = PRINT_H;
      this.draw(c.getContext('2d'), 1, false);
      return new Promise((resolve, reject) =>
        c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode PNG'))), 'image/png'),
      );
    }
  }

  // ---------------------------------------------------------------- immich

  async function immichJson(path) {
    const r = await fetch(path, { credentials: 'same-origin' });
    if (!r.ok) throw new Error(`Immich ${path} → HTTP ${r.status}`);
    return r.json();
  }

  async function immichBlob(path) {
    const r = await fetch(path, { credentials: 'same-origin' });
    if (!r.ok) throw new Error(`Immich ${path} → HTTP ${r.status}`);
    return r.blob();
  }

  async function gatherAsset(id) {
    const asset = await immichJson(`/api/assets/${id}`);
    if (asset.type !== 'IMAGE') throw new Error('Only images can be uploaded as prints.');

    // Use Immich's edited version if the photo was edited (crop/rotate) in Immich.
    const imagePath = `/api/assets/${id}/original${asset.isEdited ? '?edited=true' : ''}`;
    const imageBlob = await immichBlob(imagePath);

    // 1. VRCX JSON, which Immich already extracts into exifInfo.description.
    let meta = parseVrcxDescription(asset.exifInfo?.description);

    // 2. Otherwise read the PNG text chunks ourselves (VRCX chunk, or VRChat's own XMP).
    if (!meta && asset.originalMimeType === 'image/png') {
      const pngBlob = asset.isEdited ? await immichBlob(`/api/assets/${id}/original`) : imageBlob;
      const chunks = readPngTextChunks(await pngBlob.arrayBuffer());
      meta = parseVrcxDescription(chunks.Description) || parseVrchatXmp(chunks['XML:com.adobe.xmp']);
    }

    // Capture time: EXIF/XMP instant shown in local time, else the VRChat filename, else file date.
    const instant = asset.exifInfo?.dateTimeOriginal || meta?.createDate;
    const timestamp =
      (instant && toLocalWallClock(new Date(instant))) ||
      timestampFromFilename(asset.originalFileName) ||
      toLocalWallClock(new Date(asset.fileCreatedAt));

    return { asset, imageBlob, meta, timestamp };
  }

  // ---------------------------------------------------------------- vrchat

  function uploadPrint({ png, note, timestamp, worldId, worldName }) {
    const form = new FormData();
    form.append('image', png, 'image.png');
    form.append('timestamp', timestamp);
    form.append('note', note);
    if (worldId) form.append('worldId', worldId);
    if (worldName) form.append('worldName', worldName);

    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'POST',
        url: VRCHAT_PRINTS_URL,
        data: form,
        responseType: 'json',
        timeout: 120000,
        onload: (r) => {
          if (r.status >= 200 && r.status < 300) return resolve(r.response);
          let msg = r.response?.error?.message || r.responseText || '';
          if (r.status === 401) msg = 'Not logged in. Log into vrchat.com in this browser and try again.';
          reject(new Error(`VRChat HTTP ${r.status}: ${msg}`));
        },
        onerror: (r) => reject(new Error('Network error talking to VRChat' + (r?.error ? `: ${r.error}` : ''))),
        ontimeout: () => reject(new Error('VRChat upload timed out')),
      });
    });
  }

  // ---------------------------------------------------------------- dialog

  const DIALOG_CSS = `
    :host { all: initial; }
    .backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.6); z-index: 2147483647;
      display: flex; align-items: center; justify-content: center; font: 14px/1.4 system-ui, sans-serif; }
    .panel { background: #1f2023; color: #e8e8ea; border-radius: 14px; padding: 20px; width: min(760px, 94vw);
      max-height: 94vh; overflow: auto; box-shadow: 0 10px 40px rgba(0,0,0,.5); box-sizing: border-box; }
    h2 { margin: 0 0 12px; font-size: 18px; }
    .stage { display: flex; justify-content: center; }
    canvas { display: block; width: min(100%, calc(44vh * 2048 / 1440)); aspect-ratio: 2048 / 1440;
      border-radius: 6px; cursor: grab; touch-action: none; background: #fff; }
    canvas.dragging { cursor: grabbing; }
    .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 10px 0 4px; }
    .tools button { background: #2b2c30; color: #fff; padding: 6px 12px; border: 1px solid #3c3d42; }
    .tools button:hover { background: #36373c; }
    .tools .zoom { flex: 1; min-width: 140px; display: flex; align-items: center; gap: 8px; color: #b5b5bd; font-size: 12px; }
    .tools .zoom input { flex: 1; padding: 0; accent-color: #4250af; }
    .tools .bg { display: flex; align-items: center; gap: 6px; color: #b5b5bd; font-size: 12px; }
    .tools .bg input { width: 32px; height: 28px; padding: 0 2px; border-radius: 6px; cursor: pointer; }
    .hint, .src { font-size: 12px; color: #9a9aa2; }
    .src { margin: 6px 0 4px; }
    label { display: block; font-size: 12px; color: #b5b5bd; margin: 10px 0 4px; }
    input, textarea { width: 100%; box-sizing: border-box; background: #2b2c30; color: #fff; border: 1px solid #3c3d42;
      border-radius: 8px; padding: 8px 10px; font: inherit; }
    textarea { resize: vertical; min-height: 44px; }
    .row { display: flex; gap: 10px; }
    .row > div { flex: 1; }
    .actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 16px; }
    button { border: none; border-radius: 9999px; padding: 8px 18px; font: inherit; cursor: pointer; }
    .cancel { background: #3c3d42; color: #fff; }
    .send { background: #4250af; color: #fff; }
    button:disabled { opacity: .5; cursor: default; }
    .status { margin-top: 10px; min-height: 1.4em; font-size: 13px; }
    .err { color: #ff8a8a; } .ok { color: #8ae68a; }
  `;

  function openDialog({ frame, meta, timestamp, onSubmit }) {
    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'open' });
    const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const sourceText = meta
      ? `World info read from ${meta.source} metadata.`
      : 'No VRChat/VRCX metadata found. World fields are optional.';
    root.innerHTML = `
      <style>${DIALOG_CSS}</style>
      <div class="backdrop">
        <form class="panel">
          <h2>Upload to VRChat as print</h2>
          <div class="stage"><canvas aria-label="Print preview. Drag to move, scroll to zoom."></canvas></div>
          <div class="tools">
            <button type="button" data-act="rotl" title="Rotate left 90°">⟲ 90°</button>
            <button type="button" data-act="rotr" title="Rotate right 90°">⟳ 90°</button>
            <button type="button" data-act="fit" title="Show the whole image (letterboxed)">Fit</button>
            <button type="button" data-act="fill" title="Fill the photo area (crops)">Fill</button>
            <div class="zoom">Zoom <input type="range" id="zoom" min="0" max="1000" step="1"><span id="zoomPct"></span></div>
            <div class="bg" title="Colour of letterbox bars">Bars <input type="color" id="bg" value="#ffffff"></div>
          </div>
          <div class="hint">Drag to move, scroll or use the slider to zoom, double-click to toggle Fit/Fill.${
            frame.autoRotated ? ' Portrait image was rotated automatically.' : ''}</div>
          <div class="src">${esc(sourceText)}</div>
          <label for="note">Note (optional)</label>
          <textarea id="note" maxlength="1000"></textarea>
          <div class="row">
            <div><label for="worldName">World name</label><input id="worldName" value="${esc(meta?.worldName)}"></div>
            <div><label for="worldId">World ID</label><input id="worldId" value="${esc(meta?.worldId)}" placeholder="wrld_…"></div>
          </div>
          <label for="ts">Captured at (local time)</label>
          <input id="ts" type="datetime-local" step="1" value="${esc(timestamp)}" required>
          <div class="status"></div>
          <div class="actions">
            <button type="button" class="cancel">Cancel</button>
            <button type="submit" class="send">Upload</button>
          </div>
        </form>
      </div>`;
    document.body.appendChild(host);

    const $ = (sel) => root.querySelector(sel);
    const status = $('.status');
    const canvas = $('canvas');
    const ctx = canvas.getContext('2d');
    const zoom = $('#zoom');

    // ---- preview rendering
    let pending = false;
    const sizeCanvas = () => {
      const w = Math.min(PRINT_W, Math.round((canvas.clientWidth || 700) * (window.devicePixelRatio || 1)));
      canvas.width = w;
      canvas.height = Math.round((w * PRINT_H) / PRINT_W);
    };
    const render = () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        frame.draw(ctx, canvas.width / PRINT_W, true);
        const lo = Math.log(frame.minScale), hi = Math.log(frame.maxScale);
        zoom.value = String(Math.round(((Math.log(frame.scale) - lo) / (hi - lo)) * 1000));
        $('#zoomPct').textContent = `${Math.round((frame.scale / frame.fitScale) * 100)}%`;
      });
    };
    sizeCanvas();
    const resizeObs = new ResizeObserver(() => { sizeCanvas(); render(); });
    resizeObs.observe(canvas);
    render();

    /** Pointer position → photo-area coordinates. */
    const toArea = (e) => {
      const r = canvas.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * PRINT_W - CONTENT_X, ((e.clientY - r.top) / r.height) * PRINT_H - CONTENT_Y];
    };

    // ---- drag to pan
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      canvas.classList.add('dragging');
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const k = PRINT_W / canvas.getBoundingClientRect().width;
      frame.pan((e.clientX - drag.x) * k, (e.clientY - drag.y) * k);
      drag.x = e.clientX;
      drag.y = e.clientY;
      render();
    });
    const endDrag = () => { drag = null; canvas.classList.remove('dragging'); };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    // ---- zoom
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [ax, ay] = toArea(e);
      frame.zoomTo(frame.scale * Math.exp(-e.deltaY * 0.0015), ax, ay);
      render();
    }, { passive: false });
    canvas.addEventListener('dblclick', () => {
      frame.mode === 'fill' ? frame.fit() : frame.fill();
      render();
    });
    zoom.addEventListener('input', () => {
      const lo = Math.log(frame.minScale), hi = Math.log(frame.maxScale);
      frame.zoomTo(Math.exp(lo + (Number(zoom.value) / 1000) * (hi - lo)));
      render();
    });

    // ---- toolbar
    root.querySelectorAll('[data-act]').forEach((b) =>
      b.addEventListener('click', () => {
        ({ rotl: () => frame.rotate(-90), rotr: () => frame.rotate(90), fit: () => frame.fit(), fill: () => frame.fill() })[b.dataset.act]();
        render();
      }),
    );
    $('#bg').addEventListener('input', (e) => { frame.bg = e.target.value; render(); });

    // ---- close handling
    const close = () => {
      document.removeEventListener('keydown', onKey, true);
      resizeObs.disconnect();
      host.remove();
    };
    const onKey = (e) => {
      // Keep Immich's keyboard shortcuts from firing while the dialog is open.
      e.stopPropagation();
      if (e.key === 'Escape' && !$('.send').disabled) close();
    };
    document.addEventListener('keydown', onKey, true);
    $('.cancel').addEventListener('click', close);
    // Only close on a click that both starts and ends on the backdrop (not the end of a drag).
    let downOnBackdrop = false;
    $('.backdrop').addEventListener('pointerdown', (e) => (downOnBackdrop = e.target === e.currentTarget));
    $('.backdrop').addEventListener('click', (e) => {
      if (downOnBackdrop && e.target === e.currentTarget && !$('.send').disabled) close();
    });

    // ---- submit
    $('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const worldId = $('#worldId').value.trim();
      if (worldId && !/^wrld_[0-9a-f-]{36}$/i.test(worldId)) {
        status.className = 'status err';
        status.textContent = 'World ID should look like wrld_xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx.';
        return;
      }
      let ts = $('#ts').value;
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(ts)) ts += ':00';
      $('.send').disabled = $('.cancel').disabled = true;
      status.className = 'status';
      status.textContent = 'Rendering and uploading…';
      try {
        const png = await frame.toPng();
        const print = await onSubmit({
          png,
          note: $('#note').value,
          worldId,
          worldName: $('#worldName').value.trim(),
          timestamp: ts,
        });
        status.className = 'status ok';
        status.textContent = `Uploaded${print?.id ? ` (${print.id})` : ''}.`;
        $('.cancel').disabled = false;
        $('.cancel').textContent = 'Close';
        setTimeout(close, 2500);
      } catch (err) {
        status.className = 'status err';
        status.textContent = err.message;
        $('.send').disabled = $('.cancel').disabled = false;
      }
    });
    $('#note').focus();
  }

  // ---------------------------------------------------------------- flow

  let busy = false;
  async function startFlow(id, btn) {
    if (busy) return;
    busy = true;
    btn.style.opacity = '0.5';
    try {
      const { imageBlob, meta, timestamp } = await gatherAsset(id);
      const frame = new PrintFrame(await decodeImage(imageBlob));
      openDialog({ frame, meta, timestamp, onSubmit: (fields) => uploadPrint(fields) });
    } catch (err) {
      console.error('[vrc-print]', err);
      alert(`VRChat print: ${err.message}`);
    } finally {
      busy = false;
      btn.style.opacity = '';
    }
  }
})();
