/* Global Field Kick Off — WebGL scene.
   One InstancedMesh draws every portrait (photo atlas or initials atlas). Depth fade, dimming, highlight and
   occlusion fading are per-instance attributes. Camera moves are bounded tweens; the viewpoint before a focus is
   remembered so closing a promise returns exactly there. Labels are DOM, positioned by projection. */
window.AC = window.AC || {};
(function (AC) {
  'use strict';
  const T = window.THREE;

  const VERT = `
    attribute vec4 aRect; attribute float aAtlas; attribute float aFlip; attribute vec2 aTone; attribute vec4 aState;
    varying vec2 vUv; varying vec4 vRect; varying float vAtlas; varying vec2 vTone; varying vec4 vState; varying float vZ; varying float vShape;
    void main(){
      vShape = length(instanceMatrix[0].xyz)/max(length(instanceMatrix[1].xyz), 0.00001);     // width over height of this print
      vUv = vec2(aFlip > 0.5 ? 1.0 - uv.x : uv.x, uv.y); vRect = aRect; vAtlas = aAtlas; vTone = aTone; vState = aState;
      vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      vZ = -mv.z; gl_Position = projectionMatrix * mv;
    }`;
  const FRAG = `
    precision highp float;
    uniform sampler2D uPhotos; uniform sampler2D uInitials; uniform sampler2D uA0; uniform sampler2D uA1; uniform sampler2D uA2; uniform sampler2D uA3; uniform sampler2D uS0; uniform sampler2D uS1; uniform float uPhotoOK; uniform float uDim; uniform float uFogNear; uniform float uFogFar; uniform vec3 uFog; uniform float uTime;
    varying vec2 vUv; varying vec4 vRect; varying float vAtlas; varying vec2 vTone; varying vec4 vState; varying float vZ; varying float vShape;
    uniform float uCut;
    // vAtlas: 0 sample pool, 1 initials, 2-5 atlases of real prints, 6-7 the full-size photo on the stage; +10 = leave the colour alone
    vec3 texelOf(vec2 uv, float usePhoto){
      float a = mod(vAtlas + 0.5, 10.0) - 0.5;
      if (a < 0.5) return usePhoto > 0.5 ? texture2D(uPhotos, uv).rgb : texture2D(uInitials, uv).rgb;
      if (a < 1.5) return texture2D(uInitials, uv).rgb;
      if (a < 2.5) return texture2D(uA0, uv).rgb;
      if (a < 3.5) return texture2D(uA1, uv).rgb;
      if (a < 4.5) return texture2D(uA2, uv).rgb;
      if (a < 5.5) return texture2D(uA3, uv).rgb;
      if (a < 6.5) return texture2D(uS0, uv).rgb;
      return texture2D(uS1, uv).rgb;
    }
    vec3 samp(vec2 local, float usePhoto){
      vec3 c = texelOf(vRect.xy + clamp(local, 0.0, 1.0)*vRect.zw, usePhoto);
      // people's own photos arrive in colour; the wall is one black-and-white room
      if (vAtlas > 1.5 && vAtlas < 9.5){ float l = dot(c, vec3(0.299, 0.587, 0.114)); l = (l - 0.5)*1.08 + 0.5; c = vec3(l)*vec3(1.0, 0.985, 0.955); }
      return c;
    }
    void main(){
      float alpha = vState.z; float vis = vState.w; float light = vState.y;
      if (alpha*vis < 0.03) discard;
      // softly rounded corners, like a fine print: the distance to the rounded outline, in units of the print's height
      vec2 hp = (vUv - 0.5)*vec2(vShape, 1.0); float sd = length(max(abs(hp) - (vec2(vShape, 1.0)*0.5 - 0.05), 0.0)) - 0.05;
      float aa = max(fwidth(sd), 0.0004); float cover = 1.0 - smoothstep(-aa, aa, sd);
      if (cover < uCut) discard;
      float usePhoto = (vAtlas < 0.5 && uPhotoOK > 0.5) ? 1.0 : 0.0;
      float keep = clamp(vState.x, 0.0, 1.0);
      // the nearest prints fall out of focus, like the foreground of a photograph; a featured print never does
      float nearB = smoothstep(17.0, 7.0, vZ)*(1.0 - keep);
      vec3 c = samp(vUv, usePhoto);
      if (nearB > 0.01){ vec2 o = vec2(0.028, 0.02)*nearB; c = (c*2.0 + samp(vUv + o, usePhoto) + samp(vUv - o, usePhoto) + samp(vUv + vec2(o.x, -o.y), usePhoto) + samp(vUv - vec2(o.x, -o.y), usePhoto))/6.0; }
      // per-print tonal variation so a repeated sample portrait reads as a different print
      c = (c - 0.5)*vTone.y + 0.5; c *= vTone.x;
      // soft inner vignette, like a print under glass
      vec2 e = abs(vUv - 0.5)*2.0; float vig = 1.0 - 0.22*pow(max(e.x, e.y), 4.0); c *= vig;
      // hairline edge
      float edge = smoothstep(-0.0075, -0.0045, sd); c = mix(c, vec3(0.78, 0.75, 0.70), edge*0.35*(1.0 - nearB));      // the hairline follows the corners
      c = mix(c, vec3(dot(c, vec3(0.3,0.59,0.11)))*0.72 + 0.06, nearB*0.55);
      // atmosphere
      float f = smoothstep(uFogNear, uFogFar, vZ);
      f *= (1.0 - vState.x*0.85);
      c = mix(c, uFog, f*0.7);
      c = mix(c, vec3(dot(c, vec3(0.3,0.59,0.11))), f*0.5);
      // dim the world when something is featured; featured prints stay bright
      c *= mix(1.0 - 0.8*uDim, 1.12, keep);
      // highlight: a faint warm lift
      c += keep*vec3(0.06, 0.05, 0.03);
      // travelling light and the closing: a warm lift with a little more contrast, strongest where the air is clear
      c = mix(c, (c - 0.5)*1.18 + 0.5, clamp(light, 0.0, 1.0)*0.5);
      c += light*vec3(0.20, 0.185, 0.16)*(1.0 - f*0.6);
      c *= mix(0.3, 1.0, alpha);
      // dawn: prints come up out of the dark, horizon first
      c *= vis;
      gl_FragColor = vec4(c, cover);          // with multisampling, the alpha smooths the rounded outline
    }`;

  function easeInOut(t){ return t < 0.5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3)/2; }
  function easeOut(t){ return 1 - Math.pow(1 - t, 3); }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function createScene(opts){
    const { stage, canvas, poolSize } = opts; const REAL = !!opts.real; const rm = typeof opts.reducedMotion === 'function' ? opts.reducedMotion : () => !!opts.reducedMotion;
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setClearColor(0x0A0A0B, 1);
    renderer.outputEncoding = T.sRGBEncoding;
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(36, 16/9, 0.1, 200);
    const BASE = 1.75;           // world height of a scale-1 portrait
    const MAXN = 3000;             // the most people the wall will show

    // ---- atlases ----
    const photoTex = new T.Texture(); photoTex.encoding = T.sRGBEncoding; photoTex.minFilter = T.LinearMipmapLinearFilter; photoTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    let photoOK = 0;
    const initCanvas = document.createElement('canvas'); const ICOLS = 20, IROWS = 14, ICW = 96, ICH = 144; initCanvas.width = ICOLS*ICW; initCanvas.height = IROWS*ICH;
    const ig = initCanvas.getContext('2d'); ig.fillStyle = '#17171a'; ig.fillRect(0, 0, initCanvas.width, initCanvas.height);
    const initTex = new T.CanvasTexture(initCanvas); initTex.encoding = T.sRGBEncoding; initTex.minFilter = T.LinearMipmapLinearFilter;
    let initCount = 0;
    function drawInitialsAt(g, x, y, w, h, name){
      const k = w/96; const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
      const ini = parts.length ? ((Array.from(parts[0])[0] || '') + (parts.length > 1 ? Array.from(parts[parts.length - 1])[0] : '')).toUpperCase() : '·';
      g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
      const grd = g.createLinearGradient(x, y, x + w, y + h); grd.addColorStop(0, '#232326'); grd.addColorStop(1, '#141416'); g.fillStyle = grd; g.fillRect(x, y, w, h);
      g.strokeStyle = 'rgba(236,230,218,.14)'; g.lineWidth = 1; g.strokeRect(x + 6.5*k, y + 6.5*k, w - 13*k, h - 13*k);
      g.fillStyle = '#D9D2C5'; g.font = '300 ' + Math.round(34*k) + 'px Outfit, "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ini, x + w/2, y + h/2 + 2*k);
      g.fillStyle = '#ED1C24'; g.fillRect(x + w/2 - 9*k, y + h/2 + 30*k, 18*k, 1.5*k);
      g.restore();
    }
    function drawInitials(cell, name){ drawInitialsAt(ig, (cell % ICOLS)*ICW, Math.floor(cell/ICOLS)*ICH, ICW, ICH, name); initTex.needsUpdate = true; }

    // ---- real walls: every person has a tile in an atlas, their photo or their initials. Atlases are made as they are needed. ----
    const blankTex = new T.DataTexture(new Uint8Array([23, 23, 26, 255]), 1, 1, T.RGBAFormat); blankTex.needsUpdate = true;
    // Each sheet holds 800 small photos; up to four sheets, made only as they are needed. A phone gets smaller sheets:
    // its prints are small, and four full-size sheets would ask more of its graphics memory than is safe.
    const PHONE = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
    const ASZ = (renderer.capabilities.maxTextureSize || 4096) >= 4096 && !PHONE ? 4096 : 2048, TW = ASZ/32, TH = TW*1.25, TCOLS = 32, TROWS = Math.floor(ASZ/TH), TPER = TCOLS*TROWS;
    const atlases = []; let tileCount = 0, atlasHold = false;
    // the stage: the full-size photo of whoever has been brought forward. Two, so one can come down while the next goes up.
    const stageTex = [0, 1].map(() => { const t = new T.Texture(); t.encoding = T.sRGBEncoding; t.minFilter = T.LinearFilter; t.generateMipmaps = false; return t; });
    const stageOwner = [null, null]; let stageNext = 0;

    // ---- instanced portraits ----
    const geo = new T.PlaneGeometry(1, 1);
    const aRect = new Float32Array(MAXN*4), aAtlas = new Float32Array(MAXN), aFlip = new Float32Array(MAXN), aTone = new Float32Array(MAXN*2), aState = new Float32Array(MAXN*4);
    geo.setAttribute('aRect', new T.InstancedBufferAttribute(aRect, 4));
    geo.setAttribute('aAtlas', new T.InstancedBufferAttribute(aAtlas, 1));
    geo.setAttribute('aFlip', new T.InstancedBufferAttribute(aFlip, 1));
    geo.setAttribute('aTone', new T.InstancedBufferAttribute(aTone, 2));
    const stateAttr = new T.InstancedBufferAttribute(aState, 4).setUsage(T.DynamicDrawUsage); geo.setAttribute('aState', stateAttr);
    const smooth = (() => { try { const gl = renderer.getContext(); return gl.getParameter(gl.SAMPLES) > 1; } catch (e){ return false; } })();
    const mat = new T.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, alphaToCoverage: smooth, extensions: { derivatives: true }, uniforms: {
      uCut: { value: smooth ? 0.02 : 0.5 },
      uPhotos: { value: photoTex }, uInitials: { value: initTex }, uA0: { value: blankTex }, uA1: { value: blankTex }, uA2: { value: blankTex }, uA3: { value: blankTex }, uS0: { value: stageTex[0] }, uS1: { value: stageTex[1] }, uPhotoOK: { value: 0 }, uDim: { value: 0 }, uFogNear: { value: 30 }, uFogFar: { value: 98 }, uFog: { value: new T.Color('#121214') }, uTime: { value: 0 } } });
    function atlasAt(k){
      while (atlases.length <= k && atlases.length < 4){ const canvas = document.createElement('canvas'); canvas.width = canvas.height = ASZ; const g = canvas.getContext('2d'); g.fillStyle = '#17171a'; g.fillRect(0, 0, ASZ, ASZ);
        const tex = new T.CanvasTexture(canvas); tex.encoding = T.sRGBEncoding; tex.minFilter = T.LinearMipmapLinearFilter; tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        mat.uniforms['uA' + atlases.length].value = tex; atlases.push({ canvas, g, tex, dirty: false, last: 0 }); }
      return atlases[Math.min(k, atlases.length - 1)];
    }
    /* Point a print at its tile. A narrow print shows the middle of the 4:5 photo rather than squeezing it. */
    function applyTile(rec){
      const k = Math.min(3, Math.floor(rec.tile/TPER)), n = rec.tile % TPER, col = n % TCOLS, row = Math.floor(n/TCOLS), crop = Math.min(1, rec.home.aspect/0.8), px = 0.75;
      const x = col*TW + (1 - crop)*TW/2 + px, w = TW*crop - 2*px, y = row*TH + px, h = TH - 2*px;
      aRect.set([x/ASZ, 1 - (y + h)/ASZ, w/ASZ, h/ASZ], rec.i*4); aAtlas[rec.i] = (rec.thumb ? 2 : 12) + k;
      geo.attributes.aRect.needsUpdate = true; geo.attributes.aAtlas.needsUpdate = true;
    }
    function paintTile(rec){
      const A = atlasAt(Math.floor(rec.tile/TPER)), n = rec.tile % TPER, x = (n % TCOLS)*TW, y = Math.floor(n/TCOLS)*TH;
      if (rec.thumb) A.g.drawImage(rec.thumb, x, y, TW, TH); else drawInitialsAt(A.g, x, y, TW, TH, rec.c.displayName);
      A.dirty = true; if (rec.stageSlot == null) applyTile(rec);
    }
    function offStage(rec){ if (!rec || rec.stageSlot == null) return; stageOwner[rec.stageSlot] = null; rec.stageSlot = null; applyTile(rec); }
    function toStage(rec){
      const url = REAL && rec.c.portrait && rec.c.portrait.full; if (!url || rec.stageSlot != null) return;
      const img = new Image(); img.onload = () => { if (lifted !== rec || rec.stageSlot != null) return;
        const slot = stageNext; stageNext ^= 1; offStage(stageOwner[slot]);
        stageTex[slot].image = img; stageTex[slot].needsUpdate = true; stageOwner[slot] = rec; rec.stageSlot = slot;
        const crop = Math.min(1, rec.home.aspect/0.8); aRect.set([(1 - crop)/2, 0, crop, 1], rec.i*4); aAtlas[rec.i] = 6 + slot;
        geo.attributes.aRect.needsUpdate = true; geo.attributes.aAtlas.needsUpdate = true; };
      img.src = url;
    }
    const mesh = new T.InstancedMesh(geo, mat, MAXN); mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); mesh.frustumCulled = false; mesh.count = 0; scene.add(mesh);
    let rimU = null;
    const ss = (a, b, x) => { const k = clamp((x - a)/(b - a), 0, 1); return k*k*(3 - 2*k); };
    // choreography state: dawn, the travelling light, the crowd making way, the closing
    let dawn = null;            // { t0, dur }
    let pulseP = -1, pulseOn = false, lastPulse = 0;
    let partK = 0;
    let closing = null;         // { t0 }
    let lifted = null;          // the print pulled out of the stream onto the stage
    const camR = new T.Vector3(), camUp = new T.Vector3(), camF = new T.Vector3(), stagePos = new T.Vector3();

    // horizon: a planet limb far behind the string, with a thin warm rim of light
    {
      const H = AC.layout.HORIZON;
      const limbVert = `varying vec3 vN, vV, vW; void main(){ vN = normalize(normalMatrix*normal); vec4 mv = modelViewMatrix*vec4(position,1.0); vV = -mv.xyz; vW = (modelMatrix*vec4(position,1.0)).xyz; gl_Position = projectionMatrix*mv; }`;
      const limbU = { uCy: { value: H.center.y }, uCx: { value: H.center.x }, uR: { value: H.radius }, uDim: mat.uniforms.uDim, uRim: { value: 1 } };
      rimU = limbU.uRim;
      const body = new T.Mesh(new T.SphereGeometry(H.radius, 96, 64), new T.ShaderMaterial({ uniforms: limbU, vertexShader: limbVert,
        fragmentShader: `precision highp float; uniform float uCy, uCx, uR, uDim, uRim; varying vec3 vN, vV, vW; void main(){ float f = 1.0 - max(dot(normalize(vN), normalize(vV)), 0.0); float top = smoothstep(uCy + uR*0.5, uCy + uR*0.99, vW.y); float west = smoothstep(uCx + uR*1.1, uCx - uR*0.3, vW.x)*0.75 + 0.25; float d = (1.0 - 0.75*uDim)*uRim; vec3 c = vec3(0.030, 0.030, 0.035) + vec3(0.02, 0.018, 0.015)*pow(f, 3.0)*top*d; c += vec3(0.98, 0.90, 0.74)*pow(f, 11.0)*1.7*top*west*d; c += vec3(0.10, 0.44, 0.42)*pow(f, 4.0)*0.075*top*d; gl_FragColor = vec4(c, 1.0); }` }));
      body.position.set(H.center.x, H.center.y, H.center.z); scene.add(body);
      const glow = new T.Mesh(new T.SphereGeometry(H.radius*1.04, 96, 64), new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: limbU, vertexShader: limbVert,
        fragmentShader: `precision highp float; uniform float uCy, uCx, uR, uDim, uRim; varying vec3 vN, vV, vW; void main(){ float f = 1.0 - max(dot(normalize(vN), normalize(vV)), 0.0); float top = smoothstep(uCy + uR*0.45, uCy + uR*1.0, vW.y); float west = smoothstep(uCx + uR*1.1, uCx - uR*0.3, vW.x)*0.75 + 0.25; float a = (pow(f, 6.0)*0.12 + pow(f, 18.0)*0.7)*top*west*(1.0 - 0.75*uDim)*uRim; gl_FragColor = vec4(vec3(0.95, 0.86, 0.70)*a, a); }` }));
      glow.position.copy(body.position); scene.add(glow);
      // two faint lines of flow following the string, as in the reference
      const flowMat = new T.LineBasicMaterial({ color: 0xCFC5B4, transparent: true, opacity: 0.085 });
      [[0.9, 0.6], [-1.3, -0.5]].forEach(([oy, oz], i) => { const pts = []; for (let k = 0; k <= 120; k++){ const t = 0.02 + 0.93*k/120; const s = AC.layout.spine(t); pts.push(new T.Vector3(s.x, s.y + oy*(1 + 1.8*t) + Math.sin(t*9 + i)*0.4*t, s.z + oz*(1 + 2*t))); } scene.add(new T.Line(new T.BufferGeometry().setFromPoints(pts), flowMat)); });
    }

    // the room and the aurora: the background, drawn behind everything. The aurora is slow curtains of colour in the sky. Faint on purpose: it fills the dark without
    // competing with the portraits or the words, dims further when someone is brought forward, and rises with the dawn.
    const auroraU = { uTime: { value: 0 }, uAspect: { value: 16/9 }, uLevel: { value: 1 }, uGain: { value: 1.6 }, uDim: mat.uniforms.uDim };
    {
      const aurora = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: auroraU,
        // drawn at the far plane in screen space, so everything in the scene sits in front of it
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }`,
        fragmentShader: `precision highp float;
          uniform float uTime, uAspect, uLevel, uGain, uDim; varying vec2 vUv;
          float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
          float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
          float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 3; i++){ s += a*noise(p); p = p*2.03 + 11.7; a *= 0.5; } return s; }
          void main(){
            float x = vUv.x*uAspect, t = uTime; vec3 col = vec3(0.0);
            for (int i = 0; i < 3; i++){
              float fi = float(i);
              // the lower edge of one curtain: slow waves across the sky, never a straight line
              float edge = 0.60 + 0.115*fi + 0.085*sin(x*1.15 + t*0.040 + fi*2.3) + 0.045*sin(x*2.9 - t*0.031 + fi*1.1)
                         + 0.22*(fbm(vec2(x*1.3 + fi*3.1 + t*0.015, fi*1.7 + t*0.020)) - 0.44);
              float d = vUv.y - edge;
              float body = smoothstep(-0.045, 0.03, d)*exp(-max(d, 0.0)*(6.5 - fi));                        // a soft lower edge, a long tail upward
              float rays = fbm(vec2((x + d*0.18)*24.0 + fi*5.0 + t*0.05, d*0.9 - t*0.03));                  // the upright grain of a curtain, leaning a little
              float reach = smoothstep(0.30, 0.62, fbm(vec2(x*0.95 - t*0.012 + fi*4.0, fi*2.0 + t*0.010))); // curtains come and go along their length
              float hue = 0.5 + 0.5*sin(t*0.03 + fi*1.9 + x*0.55);                                          // the colour drifts
              vec3 low = mix(vec3(0.16, 0.86, 0.56), vec3(0.14, 0.62, 0.84), hue);                          // green to teal at the bright edge
              vec3 high = mix(vec3(0.46, 0.34, 0.95), vec3(0.80, 0.30, 0.62), hue*0.6);                     // violet to rose in the tail
              low = mix(low, high, 0.22*fi);                                                                // the upper curtains lean violet
              col += mix(low, high, clamp(d*3.4, 0.0, 1.0))*body*(0.30 + 1.25*rays*rays)*(0.12 + 0.88*reach)*(0.95 - 0.2*fi);
            }
            col *= uGain*(1.0 - smoothstep(0.84, 1.03, vUv.y));
            col = col/(1.0 + 1.0*col);                                                                      // no hot spots: the brightest parts are held back
            col *= uLevel*(1.0 - 0.65*uDim);
            // the room itself: a faint warm lift at upper left and a graphite one at lower right, as the page always had
            vec3 room = vec3(0.47, 0.43, 0.376)*0.08*max(0.0, 1.0 - length((vUv - vec2(0.18, 0.82))/vec2(0.9, 0.6))/0.6)
                      + vec3(0.20, 0.185, 0.17)*0.30*max(0.0, 1.0 - length((vUv - vec2(0.85, 0.10))/vec2(0.7, 0.5))/0.6);
            gl_FragColor = vec4(room + col, 1.0);
          }` }));
      aurora.frustumCulled = false; aurora.renderOrder = -10; scene.add(aurora);
    }

    // a soft halo behind whoever has been brought forward, in the aurora's colours, as if lit by the sky
    const haloU = { uK: { value: 0 }, uTime: auroraU.uTime };
    const halo = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: haloU,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.0); }`,
      fragmentShader: `precision highp float; uniform float uK, uTime; varying vec2 vUv;
        void main(){ vec2 p = (vUv - 0.5)*2.0; float r = length(p*vec2(1.12, 1.0)); float g = pow(max(0.0, 1.0 - r), 2.4);
          float hue = 0.5 + 0.5*sin(uTime*0.03);
          vec3 c = mix(mix(vec3(0.16, 0.80, 0.58), vec3(0.14, 0.60, 0.84), hue), vec3(0.46, 0.36, 0.92), smoothstep(-0.2, 0.9, p.y)*0.75);
          gl_FragColor = vec4(c, g*0.62*uK); }` }));
    halo.visible = false; halo.renderOrder = -5; scene.add(halo);

    // connection arcs (shared intention)
    const arcMat = new T.LineBasicMaterial({ color: 0xC9BFAE, transparent: true, opacity: 0 });
    const arcs = new T.Group(); scene.add(arcs);
    // arrival ripple
    const ripple = new T.Mesh(new T.RingGeometry(0.98, 1, 96), new T.MeshBasicMaterial({ color: 0xD9CFBF, transparent: true, opacity: 0, side: T.DoubleSide })); ripple.visible = false; scene.add(ripple);

    // ---- instance records ----
    const items = [];            // { c, home, cur, scaleCur, hl, alpha, target }
    const byId = new Map();
    const dummy = new T.Object3D();
    function add(c, animateIn, total){
      if (items.length >= MAXN) return null;
      const home = AC.layout.homeFor(c, items.length, total || items.length + 1);
      const i = items.length;
      if (animateIn) home.phase = ((0.70 - streamPos) % 1 + 1) % 1;   // a newcomer enters at the front, where the newest belong
      const rec = { c, home, i, x: home.x, y: home.y, z: home.z, s: animateIn ? 0.001 : 1, hl: 0, hlT: 0, alpha: 1, alphaT: 1, zoff: animateIn ? 7 : 0, bornAt: performance.now(), animateIn: !!animateIn, hover: 0, lift: 0, liftT: 0 };
      items.push(rec); byId.set(c.id, rec);
      const rng = AC.data.mulberry32(AC.data.hashStr(c.id + ':tone'));
      if (REAL){ rec.tile = tileCount++; rec.thumb = null; rec.stageSlot = null; aFlip[i] = 0; paintTile(rec); }
      else if (c.portrait && poolSize > 0){ const p = c.portrait.pool % poolSize; const col = p % 4, row = Math.floor(p/4); aRect.set([col/4, 1 - (row + 1)/3, 1/4, 1/3], i*4); aAtlas[i] = 0; aFlip[i] = rng() > 0.5 ? 1 : 0; }
      else { const cell = initCount++ % (ICOLS*IROWS); drawInitials(cell, c.displayName); const col = cell % ICOLS, row = Math.floor(cell/ICOLS); aRect.set([col/ICOLS, 1 - (row + 1)/IROWS, 1/ICOLS, 1/IROWS], i*4); aAtlas[i] = 1; aFlip[i] = 0; }
      if (REAL){ aTone[i*2] = 1; aTone[i*2 + 1] = 1; } else { aTone[i*2] = 0.86 + rng()*0.26; aTone[i*2 + 1] = 0.92 + rng()*0.2; }
      aState.set([0, 0, 1, 1], i*4);
      mesh.count = items.length; geo.attributes.aRect.needsUpdate = true; geo.attributes.aAtlas.needsUpdate = true; geo.attributes.aFlip.needsUpdate = true; geo.attributes.aTone.needsUpdate = true;
      return rec;
    }

    // ---- camera model ----
    const cam = { pos: new T.Vector3(0, 1.6, 26), look: new T.Vector3(0, 1.6, 0) };
    // The stream: a position that advances around the loop. It eases to a stop while something is being read.
    let streamPos = 0, streamSpeed = 1, streamSpeedT = 1, streamTarget = null; const PL = { x: 0, y: 0, z: 0, scale: 1, t: 0 };
    // Guided overview glides alongside the ribbon: one slow pass each way. People never move; the viewer does.
    const GLIDE_PERIOD = 180; const OMEGA = 2*Math.PI/GLIDE_PERIOD; let glideOn = false, phase = 0;
    function kNow(now){ return 0.5 - 0.5*Math.cos(phase + OMEGA*now/1000); }
    function glidePose(now){ const narrow = camera.aspect < 0.9; const c = AC.layout.cameraAt(kNow(now)); return { pos: new T.Vector3(c.pos.x + (narrow ? 4 : 0), c.pos.y + (narrow ? 1.5 : 0), c.pos.z + (narrow ? 2 : 0)), look: new T.Vector3(c.look.x + (narrow ? 8 : 0), c.look.y + (narrow ? 1.0 : 0), c.look.z + (narrow ? 6 : 0)) }; }
    const user = { az: 0, el: 0, dist: 0, azT: 0, elT: 0, distT: 0 };  // bounded personal exploration offsets
    let tween = null;             // { from:{pos,look}, to:{pos,look}, t0, dur }
    let saved = null;             // viewpoint saved before a focus
    const tmpV = new T.Vector3(), tmpR = new T.Vector3(), tmpU = new T.Vector3(), tmpF = new T.Vector3();
    function flyTo(pos, look, dur, dynamic){
      if (rm()) dur = Math.min(dur, 300);
      tween = { from: { pos: cam.pos.clone(), look: cam.look.clone() }, to: { pos: pos.clone(), look: look.clone() }, t0: performance.now(), dur, dynamic: !!dynamic };
    }
    function startGlide(dur){ if (glideOn && !tween) return; glideOn = true; const g = glidePose(performance.now()); flyTo(g.pos, g.look, dur == null ? 2400 : dur, true); }
    function holdCamera(){ glideOn = false; if (tween && tween.dynamic) tween.dynamic = false; }
    function viewpoint(){ return { pos: (tween ? tween.to.pos : cam.pos).clone(), look: (tween ? tween.to.look : cam.look).clone() }; }
    function dimTo(v){ dimTarget = v; }
    let dimTarget = 0, dim = 0;

    // Frame a set of records: side = 'left' puts the group left of centre leaving room for text on the right.
    function frame(recs, mode, dur){
      const aspect = camera.aspect; const tanH = Math.tan(camera.fov*Math.PI/360);
      const narrow = aspect < 0.9;
      const center = new T.Vector3(); recs.forEach(r => center.add(new T.Vector3(r.x, r.y, r.z))); center.multiplyScalar(1/recs.length);
      // approach direction: from the current camera, so the move feels continuous, blended toward straight-on
      const from = cam.pos.clone().sub(center).normalize(); from.y *= 0.4; from.normalize(); const dir = from.lerp(new T.Vector3(0, 0.08, 1).normalize(), 0.55).normalize();
      let height;
      if (mode === 'focus' || mode === 'arrival'){
        const r = recs[0]; const h = BASE*r.home.scale*focusScale(r);
        const frac = narrow ? 0.34 : 0.6; const d = h/(2*frac*tanH);
        const lateral = narrow ? 0 : 0.42*d*tanH*aspect; const vertical = narrow ? -0.32*d*tanH : 0.02*d*tanH;
        const right = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), dir).normalize();
        const look = center.clone().add(right.clone().multiplyScalar(lateral)).add(new T.Vector3(0, vertical, 0));
        const pos = look.clone().add(dir.clone().multiplyScalar(d));
        flyTo(pos, look, dur);
      } else {
        let maxR = 1.5; recs.forEach(r => { maxR = Math.max(maxR, new T.Vector3(r.x, r.y, r.z).distanceTo(center) + BASE*r.home.scale*0.9); });
        const d = maxR/(Math.min(1, aspect)*tanH)*(narrow ? 1.25 : 1.05) + 2;
        const look = center.clone().add(new T.Vector3(0, narrow ? -maxR*0.55 : 0, 0));
        flyTo(look.clone().add(dir.multiplyScalar(d)), look, dur);
      }
    }
    function focusScale(r){ return r.home.scale > 1.5 ? 1.15 : 1.45; }

    // ---- occlusion fade: anything between the camera and the featured prints fades out ----
    let featuredIds = new Set();
    function setFeatured(ids){ featuredIds = new Set(ids); items.forEach(r => { r.hlT = featuredIds.has(r.c.id) ? 1 : 0; }); }
    function clearFeatured(){ setFeatured([]); }

    // ---- arcs ----
    function showArcs(recs){
      clearArcs();
      for (let i = 0; i < recs.length; i++) for (let j = i + 1; j < recs.length; j++){
        const a = new T.Vector3(recs[i].x, recs[i].y, recs[i].z), b = new T.Vector3(recs[j].x, recs[j].y, recs[j].z);
        if (a.distanceTo(b) > 48) continue;
        const mid = a.clone().lerp(b, 0.5).add(new T.Vector3(0, a.distanceTo(b)*0.12, 1.2));
        const pts = new T.QuadraticBezierCurve3(a, mid, b).getPoints(40);
        arcs.add(new T.Line(new T.BufferGeometry().setFromPoints(pts), arcMat));
      }
      arcTarget = 0.42;
    }
    let arcTarget = 0;
    function clearArcs(){ arcTarget = 0; }
    function disposeArcs(){ while (arcs.children.length){ const l = arcs.children.pop(); l.geometry.dispose(); } }

    // ---- picking ----
    const ray = new T.Raycaster(); const ndc = new T.Vector2();
    function pick(clientX, clientY){
      const r = stage.getBoundingClientRect(); ndc.set(((clientX - r.left)/r.width)*2 - 1, -((clientY - r.top)/r.height)*2 + 1);
      ray.setFromCamera(ndc, camera); const hits = ray.intersectObject(mesh);
      for (const h of hits){ const rec = items[h.instanceId]; if (rec && rec.alpha > 0.4) return rec; }
      return null;
    }
    function project(rec, out){ tmpV.set(rec.x, rec.y, rec.z + rec.zoff).project(camera); const r = stage.getBoundingClientRect(); out.x = (tmpV.x*0.5 + 0.5)*r.width; out.y = (-tmpV.y*0.5 + 0.5)*r.height; out.visible = tmpV.z < 1 && Math.abs(tmpV.x) < 1.1 && Math.abs(tmpV.y) < 1.1; out.depth = tmpV.z;
      // on-screen half height of the print
      const h = BASE*rec.home.scale*rec.s; const d = camera.position.distanceTo(tmpU.set(rec.x, rec.y, rec.z)); out.halfH = (h/(2*d*Math.tan(camera.fov*Math.PI/360)))*r.height*0.5; out.halfW = out.halfH*rec.home.aspect; return out; }

    // ---- resize ----
    function resize(){ const r = stage.getBoundingClientRect(); const dpr = Math.min(2, window.devicePixelRatio || 1); renderer.setPixelRatio(dpr); renderer.setSize(Math.max(2, r.width), Math.max(2, r.height), false); camera.aspect = r.width/Math.max(1, r.height); camera.updateProjectionMatrix();
    }
    resize(); new ResizeObserver(resize).observe(stage);
    { const g = glidePose(performance.now()); cam.pos.copy(g.pos); cam.look.copy(g.look); }

    // ---- frame loop ----
    let last = performance.now(); let hoverRec = null; let rippleT = 99;
    function tick(now){
      const dt = Math.min(0.05, (now - last)/1000); last = now; const t = now/1000;
      // camera
      if (tween){ if (tween.dynamic){ const g = glidePose(now); tween.to.pos.copy(g.pos); tween.to.look.copy(g.look); } const k = clamp((now - tween.t0)/tween.dur, 0, 1); const e = easeInOut(k); cam.pos.lerpVectors(tween.from.pos, tween.to.pos, e); cam.look.lerpVectors(tween.from.look, tween.to.look, e); if (k >= 1) tween = null; }
      else if (glideOn){ const g = glidePose(now); cam.pos.copy(g.pos); cam.look.copy(g.look); }
      // user offsets (bounded orbit) with damping
      user.az += (user.azT - user.az)*(1 - Math.pow(0.001, dt)); user.el += (user.elT - user.el)*(1 - Math.pow(0.001, dt)); user.dist += (user.distT - user.dist)*(1 - Math.pow(0.001, dt));
      const quiet = rm(); const driftAz = quiet ? 0 : Math.sin(t*0.07)*0.045, driftEl = quiet ? 0 : Math.sin(t*0.05 + 1)*0.02;
      tmpF.copy(cam.pos).sub(cam.look); const len = tmpF.length() + user.dist; const az = Math.atan2(tmpF.x, tmpF.z) + user.az + driftAz; const el = Math.asin(clamp(tmpF.y/Math.max(0.001, tmpF.length()), -1, 1)) + user.el + driftEl;
      camera.position.set(cam.look.x + Math.sin(az)*Math.cos(el)*len, cam.look.y + Math.sin(el)*len, cam.look.z + Math.cos(az)*Math.cos(el)*len); camera.lookAt(cam.look);
      // dim
      dim += (dimTarget - dim)*(1 - Math.pow(0.02, dt)); mat.uniforms.uDim.value = dim; mat.uniforms.uTime.value = t;
      // occlusion line
      let occA = null, occB = null; if (featuredIds.size && dim > 0.3){ occA = camera.position; }
      // stream advance
      streamSpeed += (streamSpeedT - streamSpeed)*(1 - Math.pow(0.03, dt));
      if (streamTarget != null){ const diff = streamTarget - streamPos; streamPos += diff*(1 - Math.pow(0.0008, dt)); if (Math.abs(diff) < 0.00004){ streamPos = streamTarget; streamTarget = null; } }
      else if (!quiet) streamPos += dt/AC.layout.STREAM_PERIOD*streamSpeed;
      // choreography
      let dawnFront = 2, rim = 1;
      if (dawn){ const k = clamp((now - dawn.t0)/dawn.dur, 0, 1); rim = ss(0, 0.4, k); dawnFront = -0.2 + 1.55*ss(0.12, 0.92, k); if (k >= 1) dawn = null; }
      if (pulseOn){ pulseP += dt/11; if (pulseP > 1.25) pulseOn = false; }
      else if (!quiet && !closing && !featuredIds.size && now - lastPulse > 52000){ lastPulse = now; pulseOn = true; pulseP = -0.2; }
      const flare = pulseOn ? Math.max(0, 1 - (pulseP + 0.2)/0.3) : 0;
      if (rimU) rimU.value = rim*(1 + 0.6*flare);
      auroraU.uTime.value = quiet ? 60 : (t % 20000); auroraU.uLevel.value = rim; auroraU.uAspect.value = camera.aspect;
      let closeP = -1, closeHold = 0;
      if (closing){ const k = (now - closing.t0)/1000; closeP = -0.1 + 1.25*clamp(k/9, 0, 1); closeHold = ss(9, 11, k)*0.3; }
      partK += (((featuredIds.size && dim > 0.1) ? 1 : 0) - partK)*(1 - Math.pow(0.02, dt));
      // instances: positions first, so the crowd can make way around the featured prints
      const n = items.length; const camPos = camera.position;
      for (let i = 0; i < n; i++){ const r = items[i]; const h = r.home;
        const dx = quiet ? 0 : Math.sin(t*h.drift.ax + h.drift.px)*h.drift.sx, dy = quiet ? 0 : Math.sin(t*h.drift.ay + h.drift.py)*h.drift.sy;
        AC.layout.place(h, ((h.phase + streamPos) % 1 + 1) % 1, PL); h.scale = PL.scale; h.t = PL.t; r.x = PL.x + dx; r.y = PL.y + dy; r.z = PL.z; }
      // the stage: a spot in front of the camera, right of centre on a wide screen, upper half on a phone
      { const e = camera.matrixWorld.elements; camR.set(e[0], e[1], e[2]).normalize(); camUp.set(e[4], e[5], e[6]).normalize(); camF.set(-e[8], -e[9], -e[10]).normalize(); }
      const narrowV = camera.aspect < 0.9, tanH = Math.tan(camera.fov*Math.PI/360), SD = 9.5;
      const sx = narrowV ? 0 : 0.40, sy = narrowV ? 0.30 : -0.03, sFrac = narrowV ? 0.34 : 0.62;
      stagePos.copy(camPos).addScaledVector(camF, SD).addScaledVector(camR, sx*SD*tanH*camera.aspect).addScaledVector(camUp, sy*SD*tanH);
      const stageSc = (2*SD*tanH*sFrac)/BASE;
      let haloK = 0;
      const feats = []; if (partK > 0.01 && !lifted) for (const id of featuredIds){ const f = byId.get(id); if (f) feats.push(f); }
      for (let i = 0; i < n; i++){ const r = items[i]; const h = r.home;
        if (feats.length && r.hlT < 0.5){ for (const f of feats){ let ox = r.x - f.x, oy = r.y - f.y; const d = Math.hypot(ox, oy) || 0.001; const R = 2.4 + BASE*f.home.scale*focusScale(f)*1.15; if (d < R && Math.abs(r.z - f.z) < 9){ const push = (R - d)*partK; r.x += ox/d*push; r.y += oy/d*push; } } }
        let light = 0;
        if (pulseOn) light = Math.exp(-Math.pow((h.t - pulseP)/0.08, 2))*1.1;
        if (closing){ const sweep = Math.exp(-Math.pow((h.t - closeP)/0.045, 2))*1.1; light = Math.max(light, sweep, h.t < closeP ? closeHold : 0); }
        const vis = dawn ? 1 - ss(dawnFront - 0.42, dawnFront, h.t) : 1;
        if (r.animateIn){ const k = clamp((now - r.bornAt)/2600, 0, 1); const e = easeOut(k); r.s = 0.001 + e*0.999; r.zoff = 7*(1 - e); if (k >= 1) r.animateIn = false; }
        r.hl += (r.hlT - r.hl)*(1 - Math.pow(0.02, dt));
        // occlusion: fade prints that sit between the camera and any featured print
        let aT = 1;
        if (occA && r.hlT < 0.5 && !lifted){ for (const id of featuredIds){ const f = byId.get(id); if (!f) continue; tmpV.set(f.x, f.y, f.z).sub(occA); const L = tmpV.length(); tmpV.multiplyScalar(1/L); tmpU.set(r.x, r.y, r.z).sub(occA); const along = tmpU.dot(tmpV); if (along > 0 && along < L - 0.5){ const perp = tmpU.sub(tmpV.multiplyScalar(along)).length(); const rad = 1.4 + BASE*(h.scale*0.7 + f.home.scale*1.7); if (perp < rad){ aT = Math.min(aT, perp < rad*0.55 ? 0 : 0.08 + 0.3*(perp/rad)); } } } }
        if (featuredIds.size && r.hlT < 0.5 && dim > 0.2){ const dc = camPos.distanceTo(tmpU.set(r.x, r.y, r.z + r.zoff)); if (lifted){ if (dc < SD + 2.5) aT = 0; } else { if (dc < 13) aT = 0; else if (dc < 20) aT = Math.min(aT, 0.1 + 0.3*(dc - 13)/7); } }
        if (featuredIds.size && r.hlT < 0.5 && dim > 0.2){ tmpV.set(r.x, r.y, r.z).project(camera);
          if (lifted){ const behindText = narrowV ? tmpV.y < -0.1 : tmpV.x < -0.02; const behindStage = narrowV ? Math.abs(tmpV.y - sy) < 0.45 : (Math.abs(tmpV.x - sx) < 0.3 && Math.abs(tmpV.y - sy) < 0.75); aT = Math.min(aT, behindText ? 0.2 : behindStage ? 0.28 : 0.62); }
          else if (camera.aspect < 0.9 ? tmpV.y < 0.05 : tmpV.x > 0.0) aT = Math.min(aT, 0.1); }
        if (!r.c.eligible || r.pending) aT = 0;
        r.alphaT = aT; r.alpha += (r.alphaT - r.alpha)*(1 - Math.pow(0.03, dt));
        r.lift += (r.liftT - r.lift)*(1 - Math.pow(0.012, dt)); if (r.lift < 0.001 && r.liftT === 0) r.lift = 0;
        const liftK = r.lift > 0 ? easeInOut(clamp(r.lift, 0, 1)) : 0;
        const hlK = r.hl*(1 - liftK);
        let sc = r.s*h.scale*(1 + hlK*(focusScale(r) - 1))*(1 + r.hover*0.06)*(0.12 + 0.88*r.alpha);
        dummy.position.set(r.x, r.y, r.z + r.zoff + hlK*0.6);
        if (liftK > 0){ dummy.position.lerp(stagePos, liftK); sc = sc*(1 - liftK) + stageSc*liftK;
          if (liftK > haloK){ haloK = liftK; halo.position.copy(dummy.position).addScaledVector(camF, 0.5); halo.quaternion.copy(camera.quaternion); halo.scale.set(BASE*sc*2.0, BASE*sc*1.9, 1); } }
        dummy.quaternion.copy(camera.quaternion); dummy.scale.set(BASE*h.aspect*sc, BASE*sc, 1); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
        aState[i*4] = r.hl; aState[i*4 + 1] = light; aState[i*4 + 2] = r.alpha; aState[i*4 + 3] = vis;
      }
      mesh.instanceMatrix.needsUpdate = true; stateAttr.needsUpdate = true;
      haloU.uK.value = haloK*haloK; halo.visible = haloK > 0.01;
      mat.uniforms.uFogFar.value = n > 600 ? 90 : 98; mat.uniforms.uFogNear.value = n > 600 ? 26 : 30;
      arcMat.opacity += (arcTarget - arcMat.opacity)*(1 - Math.pow(0.05, dt)); if (arcMat.opacity < 0.01 && arcs.children.length && arcTarget === 0) disposeArcs();
      arcs.visible = arcMat.opacity > 0.01;
      if (ripple.visible){ rippleT += dt; const k = clamp(rippleT/2.2, 0, 1); ripple.scale.setScalar(0.6 + k*4.5); ripple.material.opacity = (1 - k)*0.5; ripple.quaternion.copy(camera.quaternion); if (k >= 1) ripple.visible = false; }
      if (!atlasHold) for (const A of atlases){ if (A.dirty && now - A.last > 500){ A.tex.needsUpdate = true; A.dirty = false; A.last = now; } }
      if (!atlasHold) renderer.render(scene, camera);          // nothing to draw while the photos load behind the veil
      if (api.onFrame) api.onFrame(now);
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);

    const api = {
      renderer, camera, items, byId, add,
      get count(){ return items.length; },
      loadPhotos(url){ return new Promise(res => { const img = new Image(); img.onload = () => { photoTex.image = img; photoTex.needsUpdate = true; mat.uniforms.uPhotoOK.value = 1; photoOK = 1; res(true); }; img.onerror = () => { mat.uniforms.uPhotoOK.value = 0; res(false); }; img.src = url; }); },
      get photosReady(){ return photoOK === 1; },
      /* Real walls: give a print its small photo (an image that has loaded), or redraw it after its person changed. */
      setThumb(rec, img){ if (!REAL || !rec) return; rec.thumb = img || null; paintTile(rec); },
      redraw(rec){ if (!REAL || !rec) return; offStage(rec); if (!rec.c.portrait) rec.thumb = null; paintTile(rec); },
      /* While many photos are arriving at once, hold the upload and send each sheet to the graphics card once. */
      holdPhotos(v){ atlasHold = !!v; },
      get capacity(){ return MAXN; },
      /* Strength of the aurora: 0 turns it off. */
      aurora(v){ auroraU.uGain.value = Math.max(0, Number(v) || 0); },
      glide(dur){ startGlide(dur); dimTo(0); },
      hold(){ holdCamera(); },
      get gliding(){ return glideOn; },
      saveViewpoint(){ saved = Object.assign(viewpoint(), { k: kNow(performance.now()), glide: glideOn }); user.azT = user.az; user.elT = user.el; user.distT = user.dist; },
      /* resumeGlide: return to the glide at the point where it was left (guided), else return to the exact still viewpoint (manual). */
      restoreViewpoint(dur, resumeGlide){ dimTo(0); if (!saved) return; if (saved.glide && resumeGlide){ const theta = Math.acos(clamp(1 - 2*saved.k, -1, 1)); phase = theta - OMEGA*performance.now()/1000; glideOn = true; const g = glidePose(performance.now()); flyTo(g.pos, g.look, dur == null ? 1800 : dur, true); } else { glideOn = false; flyTo(saved.pos, saved.look, dur == null ? 1800 : dur); } },
      stream(v){ streamSpeedT = v; },
      /* Scrub the thread by hand: positive moves it forward (toward the viewer), negative back toward the horizon. */
      scrub(d){ if (streamTarget == null) streamTarget = streamPos; streamTarget = Math.max(streamPos - 0.2, Math.min(streamPos + 0.2, streamTarget + d)); },
      get streamPos(){ return streamPos; },
      /* Set the stream so this print sits at position t along it (0 the horizon, 1 just past the viewer). */
      bring(rec, t){ if (!rec) return; streamPos = (((t == null ? 0.72 : t) - rec.home.phase) % 1 + 1) % 1; streamTarget = null; },
      /* Focus lifts the chosen print out of the stream onto the stage; the stream keeps flowing behind it. */
      focus(rec){ if (lifted && lifted !== rec) lifted.liftT = 0; setFeatured([rec.c.id]); lifted = rec; rec.liftT = 1; dimTo(0.55); toStage(rec); },
      arrival(rec){ if (lifted && lifted !== rec) lifted.liftT = 0; setFeatured([rec.c.id]); lifted = rec; rec.liftT = 1; dimTo(0.5); toStage(rec); ripple.position.set(rec.x, rec.y, rec.z - 0.05); ripple.visible = true; rippleT = 0; },
      get lifted(){ return lifted; },
      group(recs, dur){ holdCamera(); streamSpeedT = 0; setFeatured(recs.map(r => r.c.id)); frame(recs, 'group', dur == null ? 2200 : dur); dimTo(0.75); showArcs(recs); },
      pulse(ids){ ids.forEach(id => { const r = byId.get(id); if (r){ r.hl = 0.5; } }); },
      /* Dawn: the horizon brightens, then the prints come up along the stream from the horizon to the front. */
      dawn(ms){ if (rm()){ dawn = null; return; } dawn = { t0: performance.now(), dur: ms || 18000 }; lastPulse = performance.now(); },
      get dawning(){ return !!dawn; },
      /* The travelling light: one warm pulse runs the length of the stream. Also fires on its own now and then. */
      travel(){ pulseOn = true; pulseP = -0.2; lastPulse = performance.now(); },
      /* The closing: the stream stops and every print lights in turn from the horizon to the front, then holds lit. */
      closing(on){ if (on){ closing = { t0: performance.now() }; streamSpeedT = 0; } else { closing = null; } },
      get closingOn(){ return !!closing; },
      release(){ clearFeatured(); clearArcs(); dimTo(0); streamSpeedT = 1; if (lifted){ lifted.liftT = 0; lifted = null; } },
      pick, project,
      setHover(rec){ if (hoverRec && hoverRec !== rec) hoverRec.hover = 0; hoverRec = rec; if (rec) rec.hover = 1; },
      orbitBy(dAz, dEl){ user.azT = clamp(user.azT + dAz, -0.55, 0.55); user.elT = clamp(user.elT + dEl, -0.22, 0.3); },
      dollyBy(d){ user.distT = clamp(user.distT + d, -12, 16); },
      resetUser(){ user.azT = 0; user.elT = 0; user.distT = 0; },
      onFrame: null
    };
    return api;
  }

  AC.scene = { createScene };
})(window.AC);
