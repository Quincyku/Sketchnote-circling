(() => {
  const boardEl = document.getElementById('board');
  const inkCanvas = document.getElementById('ink-layer');
  const cursorCanvas = document.getElementById('cursor-layer');
  const promptForm = document.getElementById('prompt-form');
  const promptInput = document.getElementById('prompt-input');
  const analyzeBtn = document.getElementById('analyze-btn');
  const uploadBtn = document.getElementById('upload-btn');
  const fileInput = document.getElementById('file-input');
  const clearInkBtn = document.getElementById('clear-ink-btn');
  const clearBoardBtn = document.getElementById('clear-board-btn');
  const dropHint = document.getElementById('drop-hint');
  const statusEl = document.getElementById('status');

  const inkCtx = inkCanvas.getContext('2d');
  const cursorCtx = cursorCanvas.getContext('2d');

  // Maintain one continuous line across prompts/images
  let currentPen = { x: 40, y: 140 };
  let drawingQueue = [];
  let animationHandle = null;
  let isAnimating = false;

  // Track latest visible image for analysis
  let activeImage = null; // { imgEl, width, height }

  function setStatus(message) {
    statusEl.textContent = message;
  }

  function resizeCanvasesToBoard() {
    const rect = boardEl.getBoundingClientRect();
    const width = Math.floor(rect.width);
    const height = Math.floor(rect.height);
    if (inkCanvas.width !== width || inkCanvas.height !== height) {
      inkCanvas.width = width; inkCanvas.height = height;
    }
    if (cursorCanvas.width !== width || cursorCanvas.height !== height) {
      cursorCanvas.width = width; cursorCanvas.height = height;
    }
    drawCursor(currentPen.x, currentPen.y, 0);
  }

  window.addEventListener('resize', resizeCanvasesToBoard);
  resizeCanvasesToBoard();

  // Initial stationary cursor
  function clearCursorLayer() {
    cursorCtx.clearRect(0, 0, cursorCanvas.width, cursorCanvas.height);
  }

  function drawCursor(x, y, angleRad) {
    clearCursorLayer();
    cursorCtx.save();
    cursorCtx.translate(x, y);
    cursorCtx.rotate(angleRad);
    cursorCtx.fillStyle = '#000';
    cursorCtx.beginPath();
    cursorCtx.moveTo(0, 0);
    cursorCtx.lineTo(-14, -6);
    cursorCtx.lineTo(-4, 18);
    cursorCtx.closePath();
    cursorCtx.fill();
    cursorCtx.restore();
  }

  // Utility: linearly interpolate points between two coordinates
  function interpolatePoints(a, b, stepPx) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 1;
    const steps = Math.max(1, Math.ceil(dist / stepPx));
    const points = [];
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      points.push({ x: a.x + dx * t, y: a.y + dy * t });
    }
    return points;
  }

  // Queue a path of points to draw, ensuring continuous connection
  function queuePath(points) {
    if (!points || points.length === 0) return;
    const start = points[0];
    const connector = interpolatePoints(currentPen, start, 6);
    drawingQueue.push(...connector, ...points);
    startAnimation();
  }

  // Generate an imperfect ellipse path around a box
  function jitteredEllipsePath(cx, cy, rx, ry, rotationDeg = 0, count = 220, jitterRatio = 0.06) {
    const points = [];
    const rot = rotationDeg * Math.PI / 180;
    for (let i = 0; i < count; i++) {
      const t = (i / (count - 1)) * Math.PI * 2;
      const jitterX = (Math.random() - 0.5) * 2 * rx * jitterRatio;
      const jitterY = (Math.random() - 0.5) * 2 * ry * jitterRatio;
      const ex = rx * Math.cos(t) + jitterX;
      const ey = ry * Math.sin(t) + jitterY;
      const x = cx + ex * Math.cos(rot) - ey * Math.sin(rot);
      const y = cy + ex * Math.sin(rot) + ey * Math.cos(rot);
      points.push({ x, y });
    }
    return points;
  }

  function startAnimation() {
    if (isAnimating) return;
    isAnimating = true;
    const speedPxPerFrame = 3; // slow and human-like

    function step() {
      if (drawingQueue.length === 0) {
        isAnimating = false;
        animationHandle = null;
        return;
      }
      const nextPoint = drawingQueue.shift();

      // draw segment from currentPen -> nextPoint
      inkCtx.strokeStyle = '#000000';
      inkCtx.lineWidth = 2.2;
      inkCtx.lineCap = 'round';
      inkCtx.beginPath();
      inkCtx.moveTo(currentPen.x, currentPen.y);
      inkCtx.lineTo(nextPoint.x, nextPoint.y);
      inkCtx.stroke();

      const angle = Math.atan2(nextPoint.y - currentPen.y, nextPoint.x - currentPen.x);
      currentPen = nextPoint;
      drawCursor(currentPen.x, currentPen.y, angle);

      // consume a few more points per frame based on speed
      for (let i = 0; i < speedPxPerFrame && drawingQueue.length > 0; i++) {
        const p = drawingQueue.shift();
        inkCtx.beginPath();
        inkCtx.moveTo(currentPen.x, currentPen.y);
        inkCtx.lineTo(p.x, p.y);
        inkCtx.stroke();
        const a = Math.atan2(p.y - currentPen.y, p.x - currentPen.x);
        currentPen = p;
        drawCursor(currentPen.x, currentPen.y, a);
      }

      animationHandle = requestAnimationFrame(step);
    }

    animationHandle = requestAnimationFrame(step);
  }

  // ---------- Image handling ----------
  function addImageFromBlob(blob) {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.className = 'board-image';
    img.onload = () => {
      URL.revokeObjectURL(url);
      dropHint.style.display = 'none';
      boardEl.insertBefore(img, inkCanvas); // keep canvases on top
      activeImage = { imgEl: img, width: img.naturalWidth, height: img.naturalHeight };
      setStatus('Image added. Type a prompt and press Go.');
    };
    img.src = url;
  }

  uploadBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) addImageFromBlob(file);
    fileInput.value = '';
  });

  // Drag & drop
  boardEl.addEventListener('dragover', (e) => { e.preventDefault(); });
  boardEl.addEventListener('drop', (e) => {
    e.preventDefault();
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (file && file.type.startsWith('image/')) addImageFromBlob(file);
  });

  // Paste from clipboard
  window.addEventListener('paste', (e) => {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (const it of items) {
      if (it.type && it.type.startsWith('image/')) {
        addImageFromBlob(it.getAsFile());
        break;
      }
    }
  });

  clearInkBtn.addEventListener('click', () => {
    inkCtx.clearRect(0, 0, inkCanvas.width, inkCanvas.height);
    setStatus('Drawings cleared. Cursor stays where it is.');
  });

  clearBoardBtn.addEventListener('click', () => {
    Array.from(boardEl.querySelectorAll('img.board-image')).forEach(el => el.remove());
    activeImage = null;
    inkCtx.clearRect(0, 0, inkCanvas.width, inkCanvas.height);
    currentPen = { x: 40, y: 140 };
    drawCursor(currentPen.x, currentPen.y, 0);
    dropHint.style.display = '';
    setStatus('Board cleared.');
  });

  // ---------- CV library readiness ----------
  const cvReady = new Promise((resolve) => {
    function check() {
      if (window.cv && window.cv.Mat) {
        resolve();
      } else {
        setTimeout(check, 50);
      }
    }
    if (window.cv && window.cv.Mat) resolve();
    else {
      if (window.cv) {
        window.cv['onRuntimeInitialized'] = () => resolve();
      }
      check();
    }
  });

  Promise.all([cvReady]).then(() => {
    setStatus('Ready. Drop or paste an image, then type a prompt.');
  });

  // ---------- Prompt parsing ----------
  function parsePrompt(text) {
    const lower = text.toLowerCase();
    const wantsText = /(text|word|words|handwrite|hand-written|handwritten|ocr)/.test(lower);
    const wantsRound = /(round|circle shape|circular|circles|oval|dot|head|eye)/.test(lower);
    const quoted = Array.from(lower.matchAll(/"([^"]+)"|'([^']+)'/g)).map(m => (m[1] || m[2]).trim());
    // If no explicit mode keywords, guess: if there are quotes => text; else round shapes
    const modeText = wantsText || quoted.length > 0;
    const modeRound = wantsRound || (!modeText);
    return { modeText, modeRound, terms: quoted };
  }

  // ---------- OCR (Tesseract.js) ----------
  function rasterizeImageToCanvas(imgEl, maxSide = 1600) {
    const naturalW = imgEl.naturalWidth;
    const naturalH = imgEl.naturalHeight;
    const scale = Math.min(1, maxSide / Math.max(naturalW, naturalH));
    const w = Math.max(1, Math.round(naturalW * scale));
    const h = Math.max(1, Math.round(naturalH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(imgEl, 0, 0, w, h);
    return { canvas, width: w, height: h };
  }

  async function detectTextTargetsOnActiveImage(terms) {
    if (!activeImage) return [];
    const imgEl = activeImage.imgEl;
    const { canvas } = rasterizeImageToCanvas(imgEl);
    // Pass a canvas, avoiding network fetches of blob URLs inside the worker
    const { data } = await Tesseract.recognize(canvas, 'eng', {
      preserve_interword_spaces: 1
    });
    const results = [];
    const filterTerms = (terms || []).map(t => t.toLowerCase());
    for (const w of data.words || []) {
      const text = (w.text || '').toLowerCase().trim();
      if (filterTerms.length > 0) {
        if (!filterTerms.some(t => text.includes(t))) continue;
      }
      const { x0, y0, x1, y1 } = w.bbox;
      // Position relative to image element on the board
      const rect = imgEl.getBoundingClientRect();
      const boardRect = boardEl.getBoundingClientRect();
      // Map from OCR canvas coordinates back to displayed image size
      const scaleX = rect.width / canvas.width;
      const scaleY = rect.height / canvas.height;
      const cx = (x0 + x1) / 2 * scaleX + (rect.left - boardRect.left);
      const cy = (y0 + y1) / 2 * scaleY + (rect.top - boardRect.top);
      const rx = (x1 - x0) / 2 * scaleX * 1.1;
      const ry = (y1 - y0) / 2 * scaleY * 1.35;
      results.push({ type: 'ellipse', cx, cy, rx, ry, rot: 0 });
    }
    return results;
  }

  // ---------- Round shape detection (OpenCV.js) ----------
  function detectRoundShapesOnActiveImage() {
    if (!activeImage) return [];
    const imgEl = activeImage.imgEl;
    const rect = imgEl.getBoundingClientRect();
    const boardRect = boardEl.getBoundingClientRect();

    // Prepare cv.Mat from image element
    const src = cv.imread(imgEl);
    const gray = new cv.Mat();
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    cv.medianBlur(gray, gray, 5);

    const circles = new cv.Mat();
    // dp=1.2, minDist proportional to smallest dimension
    const minDist = Math.max(12, Math.min(src.rows, src.cols) / 24);
    cv.HoughCircles(gray, circles, cv.HOUGH_GRADIENT, 1.2, minDist, 100, 28, 8, 0);

    const results = [];
    const scaleX = rect.width / imgEl.naturalWidth;
    const scaleY = rect.height / imgEl.naturalHeight;

    for (let i = 0; i < circles.cols; ++i) {
      const x = circles.data32F[i * 3];
      const y = circles.data32F[i * 3 + 1];
      const r = circles.data32F[i * 3 + 2];
      const cx = x * scaleX + (rect.left - boardRect.left);
      const cy = y * scaleY + (rect.top - boardRect.top);
      const rx = r * scaleX * 1.2;
      const ry = r * scaleY * 1.2;
      results.push({ type: 'ellipse', cx, cy, rx, ry, rot: 0 });
    }

    src.delete(); gray.delete(); circles.delete();
    return results;
  }

  // ---------- Analyze ----------
  async function analyzePrompt(text) {
    if (!activeImage) {
      setStatus('Add an image first.');
      return;
    }
    analyzeBtn.disabled = true;
    setStatus('Analyzing…');
    const { modeText, modeRound, terms } = parsePrompt(text);
    try {
      const targets = [];
      if (modeText) {
        const t = await detectTextTargetsOnActiveImage(terms);
        targets.push(...t);
      }
      if (modeRound) {
        const r = await detectRoundShapesOnActiveImage();
        targets.push(...r);
      }

      if (targets.length === 0) {
        setStatus('No targets found. Try a different prompt.');
        return;
      }

      // Create and queue imperfect circle paths for each target
      for (const tg of targets) {
        if (tg.type === 'ellipse') {
          const pts = jitteredEllipsePath(tg.cx, tg.cy, tg.rx, tg.ry, tg.rot);
          queuePath(pts);
        }
      }
      setStatus(`Drawing ${targets.length} item(s)…`);
    } catch (err) {
      console.error(err);
      setStatus('Error during analysis. Check console.');
    } finally {
      analyzeBtn.disabled = false;
    }
  }

  promptForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = promptInput.value.trim();
    if (!text) return;
    analyzePrompt(text);
  });

  // Initial cursor render
  drawCursor(currentPen.x, currentPen.y, 0);
})();


