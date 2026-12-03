const CDN = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/";
const MODEL = "https://huggingface.co/zwh20081/yolo26-onnx/resolve/08680d55d85937d5b759a9926fd2b1378d413c74/yolo26n.onnx";
const HASH = "356b2726bbdba982e2a304e14b4d9a18b2726b7705b3206093d21331e4dbdd98";
const VEHICLES = [2, 3, 5, 7];
const SIZE = 640;
const FRAME_INTERVAL = 0.16;
const COLS = 72;
const ROWS = 42;
const $ = id => document.getElementById(id);
const video = $("video");
const view = $("view");
const context = view.getContext("2d");
const frame = document.createElement("canvas");
const frameContext = frame.getContext("2d");
const modelCanvas = document.createElement("canvas");
modelCanvas.width = modelCanvas.height = SIZE;
const modelContext = modelCanvas.getContext("2d", { willReadFrequently: true });
const density = document.createElement("canvas");
density.width = COLS;
density.height = ROWS;
const densityContext = density.getContext("2d");
const heat = densityContext.createImageData(COLS, ROWS);
const cells = new Float32Array(COLS * ROWS);
const palette = [[43, 107, 248], [30, 218, 204], [255, 213, 94], [244, 77, 45]];
let modelPromise;
let inFlight;
let run;
let currentTracks = [];
let nextId = 1;
let crossings = [];
let visible = [];
let sampleTime = 0;
let assumedDistance = false;
let lastKind;

function status(message, error = false) {
  $("status").textContent = message;
  $("status").dataset.error = error;
}

function calibration() {
  return {
    a: Number($("gate-a").value) / 100,
    b: Number($("gate-b").value) / 100,
    distance: $("distance").validity.valid ? $("distance").valueAsNumber : NaN,
  };
}

function clearMeasurements() {
  currentTracks = [];
  visible = [];
  crossings = [];
  cells.fill(0);
  nextId = 1;
}

function controls() {
  for (const id of ["demo", "upload", "share"]) $(id).disabled = Boolean(run);
  $("stop").disabled = !run;
}

function stopRun() {
  if (!run) return;
  const active = run;
  run = null;
  active.controller.abort();
  active.stream?.getTracks().forEach(track => track.stop());
  video.pause();
  video.srcObject = null;
  video.removeAttribute("src");
  video.load();
  if (active.url) URL.revokeObjectURL(active.url);
  controls();
}

function loadModel() {
  if (!modelPromise) {
    modelPromise = (async () => {
      if (!window.ort) throw new Error("ONNX Runtime is unavailable. Check your internet connection and reload.");
      const response = await fetch(MODEL, { signal: AbortSignal.timeout(90000) });
      if (!response.ok) throw new Error(`Model download returned HTTP ${response.status}.`);
      const bytes = await response.arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      const hash = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
      if (hash !== HASH) throw new Error("The downloaded model did not match its checksum.");
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.wasmPaths = CDN;
      return ort.InferenceSession.create(bytes, { executionProviders: ["wasm"] });
    })().catch(error => { modelPromise = null; throw error; });
  }
  return modelPromise;
}

function anchor(box) {
  return { x: (box.x1 + box.x2) / (2 * frame.width), y: box.y2 / frame.height };
}

function crossingTime(previous, point, gate) {
  const offset = previous.y - gate;
  const displacement = point.y - previous.y;
  if (displacement === 0 || !((offset < 0 && point.y >= gate) || (offset > 0 && point.y <= gate))) return null;
  return previous.t - offset * (point.t - previous.t) / displacement;
}

function addDensity(point, time) {
  const x = Math.min(COLS - 1, Math.floor(point.x * COLS));
  const y = Math.min(ROWS - 1, Math.floor(point.y * ROWS));
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const cx = x + dx;
      const cy = y + dy;
      if (cx >= 0 && cx < COLS && cy >= 0 && cy < ROWS) {
        cells[cy * COLS + cx] += Math.exp(-(dx * dx + dy * dy) / 4) * time;
      }
    }
  }
}

function observe(track, box, t, settings) {
  const point = { ...anchor(box), t };
  if (track.point) {
    const elapsed = t - track.point.t;
    const timeA = crossingTime(track.point, point, settings.a);
    const timeB = crossingTime(track.point, point, settings.b);
    track.vx = 0.35 * track.vx + 0.65 * (point.x - track.point.x) / elapsed;
    track.vy = 0.35 * track.vy + 0.65 * (point.y - track.point.y) / elapsed;
    if (timeA !== null && track.timeA === undefined) {
      track.timeA = timeA;
      track.event = { id: track.id, label: box.label, time: timeA, speed: null };
      crossings.push(track.event);
    }
    if (timeB !== null && track.timeB === undefined) track.timeB = timeB;
    if (track.event && track.event.speed === null && track.timeB !== undefined) {
      const transit = Math.abs(track.timeB - track.timeA);
      if (transit >= .15 && transit <= 60 && Math.abs(settings.a - settings.b) >= .08 && settings.distance > 0) {
        track.event.speed = 3.6 * settings.distance / transit;
      }
    }
    addDensity(point, Math.min(elapsed, .5));
  } else {
    addDensity(point, FRAME_INTERVAL);
  }
  track.box = box;
  track.point = point;
}

function trackVehicles(boxes, t) {
  const settings = calibration();
  currentTracks = currentTracks.filter(track => t - track.point.t <= .85);
  const pairs = [];
  const anchors = boxes.map(anchor);
  for (const track of currentTracks) {
    const elapsed = t - track.point.t;
    if (elapsed <= 0) continue;
    const predictionX = track.point.x + track.vx * elapsed;
    const predictionY = track.point.y + track.vy * elapsed;
    anchors.forEach((point, index) => {
      const distance = Math.hypot((point.x - predictionX) * frame.width / frame.height, point.y - predictionY);
      const overlap = YoloCore.iou(track.box, boxes[index]);
      if (distance < Math.min(.25, .085 + .28 * elapsed) || overlap > .28) {
        const classPenalty = track.box.cls === boxes[index].cls ? 0 : .025;
        pairs.push({track, index, cost: distance - .1 * overlap + classPenalty});
      }
    });
  }
  pairs.sort((a, b) => a.cost - b.cost);
  const used = new Set();
  const matching = new Set();
  visible = [];
  for (const {track, index} of pairs) {
    if (used.has(index) || matching.has(track)) continue;
    observe(track, boxes[index], t, settings);
    used.add(index);
    matching.add(track);
    visible.push(track);
  }
  boxes.forEach((box, index) => {
    if (used.has(index)) return;
    const track = { id: nextId++, vx: 0, vy: 0 };
    observe(track, box, t, settings);
    currentTracks.push(track);
    visible.push(track);
  });
}

function paintHeatmap() {
  const maximum = Math.max(.25, ...cells);
  cells.forEach((value, i) => {
    const intensity = Math.sqrt(value / maximum);
    const scale = intensity * (palette.length - 1);
    const low = Math.min(palette.length - 2, Math.floor(scale));
    const fraction = scale - low;
    for (let c = 0; c < 3; c++) heat.data[i * 4 + c] = palette[low][c] + fraction * (palette[low + 1][c] - palette[low][c]);
    heat.data[i * 4 + 3] = 192 * intensity;
  });
  densityContext.putImageData(heat, 0, 0);
  context.drawImage(density, 0, 0, view.width, view.height);
}

function drawLabel(text, x, y, color) {
  const width = context.measureText(text).width + 12;
  const left = Math.max(0, Math.min(view.width - width, x));
  const top = Math.max(0, Math.min(view.height - 24, y));
  context.fillStyle = "#07131dea";
  context.fillRect(left, top, width, 24);
  context.fillStyle = color;
  context.fillText(text, left + 6, top + 16);
}

function render() {
  const formatSpeed = number => `${Math.round(number)} km/h`;
  $("count").textContent = crossings.length;
  $("visible").textContent = visible.length;
  const speeds = crossings.flatMap(event => event.speed === null ? [] : [event.speed]).sort((a, b) => a - b);
  const middle = Math.floor(speeds.length / 2);
  const median = speeds.length % 2 ? speeds[middle] : (speeds[middle - 1] + speeds[middle]) / 2;
  $("speed").textContent = speeds.length ? formatSpeed(median) : "—";
  $("speed-note").textContent = assumedDistance ? "Demo estimate · assumed gate distance" : "Median between gates A and B";
  $("time").textContent = view.hidden ? "" : `${sampleTime.toFixed(1)} s · YOLO26n`;
  const events = $("events");
  events.replaceChildren();
  if (!crossings.length) {
    const cell = events.insertRow().insertCell();
    cell.colSpan = 3;
    cell.textContent = "Awaiting crossings";
  }
  for (const event of crossings.slice(-5).reverse()) {
    const row = events.insertRow();
    for (const item of [`${event.label} #${event.id}`, `${event.time.toFixed(1)} s`, event.speed === null ? "—" : formatSpeed(event.speed)]) {
      row.insertCell().textContent = item;
    }
  }
  if (view.hidden) return;
  const {a, b} = calibration();
  context.drawImage(frame, 0, 0);
  if ($("heatmap").checked) paintHeatmap();
  context.font = "bold 14px system-ui";
  for (const [label, y, color] of [["A · count", a, "#80fff2"], ["B · speed", b, "#ffd285"]]) {
    const py = y * view.height;
    context.strokeStyle = color;
    context.lineWidth = 2;
    context.setLineDash([9, 5]);
    context.beginPath();
    context.moveTo(0, py);
    context.lineTo(view.width, py);
    context.stroke();
    context.setLineDash([]);
    drawLabel(label, 7, py - 27, color);
  }
  for (const {box, id, event} of visible) {
    context.strokeStyle = "#82fff1";
    context.strokeRect(box.x1, box.y1, box.x2 - box.x1, box.y2 - box.y1);
    const speed = event?.speed == null ? "" : ` · ${formatSpeed(event.speed)}`;
    drawLabel(`${box.label} #${id}${speed}`, box.x1, box.y1 - 24, "#b0fff3");
  }
}

function waitForVideo(event, signal) {
  const abortController = new AbortController();
  const cancel = AbortSignal.any([signal, AbortSignal.timeout(20000)]);
  return new Promise((resolve, reject) => {
    if (cancel.aborted) { reject(cancel.reason); return; }
    video.addEventListener(event, () => { abortController.abort(); resolve(); }, { once: true, signal: abortController.signal });
    video.addEventListener("error", () => { abortController.abort(); reject(new Error("The recording could not be decoded.")); }, { once: true, signal: abortController.signal });
    cancel.addEventListener("abort", () => { abortController.abort(); reject(cancel.reason); }, { once: true, signal: abortController.signal });
  });
}

async function analyse(model, time, active) {
  if (run !== active) return;
  const width = Math.min(video.videoWidth, 960);
  const height = Math.round(video.videoHeight * width / video.videoWidth);
  if (frame.width !== width || frame.height !== height) {
    view.width = frame.width = width;
    view.height = frame.height = height;
    clearMeasurements();
  }
  frameContext.drawImage(video, 0, 0, width, height);
  const plan = YoloCore.letterbox(width, height, SIZE);
  modelContext.fillStyle = "#727272";
  modelContext.fillRect(0, 0, SIZE, SIZE);
  modelContext.drawImage(frame, plan.left, plan.top, plan.w, plan.h);
  const pixels = modelContext.getImageData(0, 0, SIZE, SIZE).data;
  const area = SIZE * SIZE;
  const input = new Float32Array(3 * area);
  for (let i = 0; i < area; i++) {
    input[i] = pixels[4 * i] / 255;
    input[area + i] = pixels[4 * i + 1] / 255;
    input[2 * area + i] = pixels[4 * i + 2] / 255;
  }
  const tensor = new ort.Tensor("float32", input, [1, 3, SIZE, SIZE]);
  let outputs;
  try {
    inFlight = model.run({[model.inputNames[0]]: tensor});
    outputs = await inFlight;
    if (run !== active) return;
    const decoded = YoloCore.decode(outputs[model.outputNames[0]], plan, width, height);
    const filtered = {...decoded, boxes: decoded.boxes.filter(box => VEHICLES.includes(box.cls))};
    const candidates = YoloCore.select(filtered, .20, .45, "all", 80);
    const boxes = [];
    for (const box of candidates) {
      if (!boxes.some(kept => YoloCore.iou(kept, box) > .48)) boxes.push(box);
    }
    trackVehicles(boxes, time);
    sampleTime = time;
    view.hidden = false;
    $("placeholder").hidden = true;
    render();
  } finally {
    tensor.dispose();
    for (const output of Object.values(outputs || {})) output.dispose();
  }
}

async function recorded(model, active) {
  for (let t = 0; t < video.duration - .04 && run === active; t += FRAME_INTERVAL) {
    if (Math.abs(t - video.currentTime) > .001) {
      const ready = waitForVideo("seeked", active.controller.signal);
      video.currentTime = t;
      await ready;
    }
    await analyse(model, video.currentTime, active);
    if (run === active) status(`Analysing recording… ${Math.round(100 * t / video.duration)}%`);
  }
  if (run === active) {
    stopRun();
    status("Recording analysed. The final view and results are ready.");
  }
}

async function live(model, active) {
  const start = video.currentTime;
  let last = -Infinity;
  while (run === active) {
    const time = video.currentTime - start;
    if (video.readyState >= 2 && time - last >= FRAME_INTERVAL) {
      await analyse(model, time, active);
      last = time;
    }
    await new Promise(resolve => setTimeout(resolve, 25));
  }
}

async function start(kind, file) {
  if (run) return;
  const active = { controller: new AbortController() };
  run = active;
  controls();
  try {
    if (kind === "live") {
      if (!navigator.mediaDevices?.getDisplayMedia) throw new Error("Tab sharing requires Chrome or Edge on HTTPS or localhost.");
      active.stream = await navigator.mediaDevices.getDisplayMedia({video: {displaySurface: "browser"}, audio: false});
      if (run !== active) { active.stream.getTracks().forEach(track => track.stop()); return; }
      const track = active.stream.getVideoTracks()[0];
      if (track.getSettings().displaySurface !== "browser") throw new Error("Select a browser tab with a fixed traffic camera.");
      track.addEventListener("ended", () => { if (run === active) { stopRun(); status("Tab sharing ended. The results are still visible."); } });
      video.srcObject = active.stream;
      await video.play();
    } else {
      const ready = waitForVideo("loadeddata", active.controller.signal);
      active.url = file ? URL.createObjectURL(file) : null;
      video.src = active.url || "./traffic-demo.mp4";
      await ready;
      if (!Number.isFinite(video.duration)) throw new Error("Choose a recording with a finite duration.");
    }
    if (run !== active) return;
    const demo = kind === "demo";
    if (lastKind !== kind) {
      assumedDistance = demo;
      $("gate-a").value = 36;
      $("gate-b").value = 72;
      $("distance").value = demo ? "5" : "";
      $("calibration").textContent = demo ? "The demo uses an assumed 5 m between the gates." : "Enter the measured distance along the road between the gates.";
    }
    lastKind = kind;
    $("camera-title").textContent = demo ? "CCTV sample recording" : kind === "live" ? "Shared CCTV tab" : "CCTV recording";
    view.hidden = true;
    $("placeholder").hidden = false;
    clearMeasurements();
    render();
    status("Loading the verified YOLO26n model…");
    const model = await loadModel();
    await inFlight?.catch(() => {});
    if (run !== active) return;
    if (kind === "live") {
      status("Analysing the shared traffic tab.");
      await live(model, active);
    } else {
      await recorded(model, active);
    }
  } catch (error) {
    if (run === active) { stopRun(); status(error.message || "The traffic source could not be analysed.", true); }
  }
}

$("demo").onclick = () => start("demo");
$("share").onclick = () => start("live");
$("upload").onclick = () => $("file").click();
$("file").onchange = () => {
  const file = $("file").files[0];
  $("file").value = "";
  if (file) start("file", file);
};
$("stop").onclick = () => { stopRun(); status("Analysis stopped. The current results are still visible."); };
$("heatmap").onchange = render;
for (const id of ["gate-a", "gate-b", "distance"]) {
  $(id).addEventListener("change", () => {
    if (id === "distance") assumedDistance = false;
    const {a, b} = calibration();
    $("calibration").textContent = Math.abs(a - b) < .08 ? "Separate the gates to estimate speed." : "Calibration updated. Run the same recording again to compare settings.";
    clearMeasurements();
    render();
  });
}
