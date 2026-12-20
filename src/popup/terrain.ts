// The animated sound terrain behind the popup's header: ridgelines of a 3D landscape that roll
// toward the viewer. Plain WebGL, no library, so the popup stays small and opens fast.
//
// Stopped, the terrain lies almost flat and drifts. Running, it moves with the tab's output level.
// Each muted word sends a coral shockwave from the horizon to the front: a crest rises ahead of it,
// the land behind it falls flat and slowly recovers, and the whole terrain flashes coral for a moment.

const ROWS = 40; // ridgelines, far to near
const COLS = 30; // grid lines running into the distance
const SEGMENTS = 140; // points along each line
const MAX_BANDS = 4; // mute bands on screen at once
const BAND_SEC = 1.8; // time for a band to cross from the horizon to the front

const VERTEX = `
attribute vec2 a; // x in [-1, 1], z in [0, 1] from near to far
uniform float uPhase, uAmp, uAspect, uBands[${MAX_BANDS}];
varying float vFog, vMute, vHeight;

float land(float x, float d) {
  return sin(x * 1.3 + uPhase * 0.7) * cos(d * 1.7) * 0.5
       + sin(x * 0.55 - d * 0.9 + uPhase * 0.35) * 0.6
       + sin(x * 2.6 + d * 2.3 - uPhase * 0.5) * 0.18;
}

void main() {
  float depth = 1.0 + a.y * 4.0;
  float x = a.x * 11.0;
  float mute = 0.0; // how coral this point is
  float flatten = 0.0; // how much of the land's height is taken away
  float crest = 0.0; // the wave's height above the land
  for (int i = 0; i < ${MAX_BANDS}; i++) {
    if (uBands[i] < 0.0) continue;
    float pos = 1.0 - uBands[i] / ${BAND_SEC.toFixed(1)}; // where the band is, in z
    float d = a.y - pos; // negative ahead of the band (toward the viewer), positive behind
    float b = d / 0.11;
    float band = exp(-b * b);
    float w = (d + 0.13) / 0.07;
    float wave = exp(-w * w); // just ahead of the band
    float wake = d > 0.0 ? exp(-d / 0.3) : 0.0; // flattened land behind it, recovering
    mute = max(mute, max(band, max(wave * 0.9, wake * 0.3)));
    flatten = max(flatten, max(band, wake * 0.85));
    crest = max(crest, wave);
  }
  // Scrolling the phase with depth makes the land roll toward the viewer.
  float h = land(x, depth + uPhase) * uAmp * (1.0 - 0.97 * flatten) + crest * (0.35 + 0.5 * uAmp);
  vHeight = h;
  vMute = mute;
  vFog = pow(1.0 - a.y, 1.2) * smoothstep(0.0, 0.1, a.y);
  float y = -0.9 + h * 0.6;
  // Perspective from a camera above the land looking down +z; the horizon sits near the top.
  gl_Position = vec4(x * 1.7 / uAspect, y * 2.2 + 0.7 * depth, 0.0, depth);
}`;

const FRAGMENT = `
precision mediump float;
uniform float uAlpha, uFlash;
varying float vFog, vMute, vHeight;
void main() {
  vec3 teal = vec3(0.184, 0.71, 0.678);
  vec3 coral = vec3(1.0, 0.54, 0.4);
  // The wave is fogged less than the land, so it reads from the horizon on.
  float glow = uAlpha * (vFog * (0.75 + 0.9 * max(vHeight, 0.0) + 0.3 * uFlash) + sqrt(vFog) * 1.1 * vMute);
  vec3 color = mix(teal, coral, max(vMute, uFlash * 0.5));
  // Premultiplied and blended additively: crossings glow and dark parts stay see-through.
  gl_FragColor = vec4(color * glow, min(glow, 1.0));
}`;

export interface Terrain {
  setRunning(running: boolean): void;
  /** The tab's output level, 0 to 1. */
  setLevel(level: number): void;
  /** A word was muted. */
  pulse(): void;
  /** Stops drawing while paused, such as while the canvas is scrolled out of view. */
  setPaused(paused: boolean): void;
}

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
}

function lines(): { rows: Float32Array; cols: Float32Array } {
  const rows: number[] = [];
  const cols: number[] = [];
  for (let r = 0; r < ROWS; r++) {
    const z = r / (ROWS - 1);
    for (let i = 0; i < SEGMENTS; i++) rows.push(-1 + (2 * i) / SEGMENTS, z, -1 + (2 * (i + 1)) / SEGMENTS, z);
  }
  for (let c = 0; c < COLS; c++) {
    const x = -1 + (2 * c) / (COLS - 1);
    for (let i = 0; i < SEGMENTS; i++) cols.push(x, i / SEGMENTS, x, (i + 1) / SEGMENTS);
  }
  return { rows: new Float32Array(rows), cols: new Float32Array(cols) };
}

/** Draws the terrain on the canvas, or returns null (and draws nothing) if WebGL is unavailable. */
export function createTerrain(canvas: HTMLCanvasElement): Terrain | null {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) return null;
  const vs = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram();
  if (!vs || !fs || !program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  const { rows, cols } = lines();
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, rows.byteLength + cols.byteLength, gl.STATIC_DRAW);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, rows);
  gl.bufferSubData(gl.ARRAY_BUFFER, rows.byteLength, cols);
  const loc = gl.getAttribLocation(program, 'a');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const u = (name: string): WebGLUniformLocation | null => gl.getUniformLocation(program, name);
  const uPhase = u('uPhase');
  const uAmp = u('uAmp');
  const uAspect = u('uAspect');
  const uBands = u('uBands');
  const uAlpha = u('uAlpha');
  const uFlash = u('uFlash');

  // Additive blending makes crossing lines glow.
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.clearColor(0, 0, 0, 0);

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let running = false;
  let level = 0;
  let amp = 0.18;
  let speed = 0.25;
  let phase = 4; // starts mid-wave, so even a still frame has some shape
  const bands: number[] = []; // start times in seconds
  let last = performance.now();
  let frame = 0;
  let paused = false;

  function draw(now: number): void {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const k = 1 - Math.exp(-dt * 3); // eases amp and speed toward their targets
    amp += ((running ? 0.42 + 0.75 * level : 0.18) - amp) * k;
    speed += ((running ? 0.6 + 1.2 * level : 0.25) - speed) * k;
    phase += dt * speed;
    while (now / 1000 - (bands[0] ?? Infinity) > BAND_SEC) bands.shift();

    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl!.viewport(0, 0, w, h);
    gl!.clear(gl!.COLOR_BUFFER_BIT);
    gl!.uniform1f(uPhase, phase);
    gl!.uniform1f(uAmp, amp);
    gl!.uniform1f(uAspect, w / Math.max(h, 1));
    const ages = Array.from({ length: MAX_BANDS }, (_, i) => {
      const start = bands[i];
      return start === undefined ? -1 : now / 1000 - start; // -1: no band
    });
    gl!.uniform1fv(uBands, ages);
    // A brief coral flash over the whole terrain as each wave sets off.
    gl!.uniform1f(uFlash, Math.max(0, ...ages.map((age) => (age < 0 ? 0 : Math.exp(-age * 3.5)))));
    gl!.uniform1f(uAlpha, 0.8);
    gl!.drawArrays(gl!.LINES, 0, rows.length / 2);
    gl!.uniform1f(uAlpha, 0.22);
    gl!.drawArrays(gl!.LINES, rows.length / 2, cols.length / 2);
  }

  function loop(): void {
    // performance.now(), not the frame's timestamp, so band ages share pulse()'s clock.
    draw(performance.now());
    frame = still.matches || paused ? 0 : requestAnimationFrame(loop);
  }

  function wake(): void {
    if (still.matches) {
      // Reduced motion: one settled frame for the current state, no movement.
      amp = running ? 0.42 + 0.75 * level : 0.18;
      bands.length = 0;
      last = performance.now();
      draw(last);
    } else if (!frame && !paused) {
      last = performance.now();
      frame = requestAnimationFrame(loop);
    }
  }

  still.addEventListener('change', wake);
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    cancelAnimationFrame(frame);
    frame = 0;
    canvas.hidden = true;
  });
  wake();

  return {
    setRunning(next) {
      if (next === running) return;
      running = next;
      if (!next) level = 0;
      if (still.matches) wake();
    },
    setLevel(next) {
      // Rise fast, fall slowly, so the land swells with speech instead of flickering.
      level = next > level ? next : level * 0.85 + next * 0.15;
    },
    pulse() {
      if (still.matches) return;
      if (bands.length === MAX_BANDS) bands.shift();
      bands.push(performance.now() / 1000);
    },
    setPaused(next) {
      if (next === paused) return;
      paused = next;
      if (paused) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else wake();
    },
  };
}
