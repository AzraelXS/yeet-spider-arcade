// YS engine · gfx: raw WebGL1 renderer. One flat-shaded lit shader with fog, emissive,
// floor materials, planar stencil shadows. Low-poly meshes are generated from code.
(function (YS) {
  const { add, sub, mul, dot, cross, norm, lerp, nmat } = YS.math;

  const VS = `attribute vec3 aP,aN;uniform mat4 uM,uVP;uniform mat3 uNM;uniform float uShadow;uniform vec3 uL;
varying vec3 vN,vW;void main(){vec4 w=uM*vec4(aP,1.);if(uShadow>.5){w.xyz-=uL*((w.y-.015)/uL.y);}
vW=w.xyz;vN=uNM*aN;gl_Position=uVP*w;}`;
  // uChk: 0 plain · 1 lab grid checker · 2 mowed turf stripes with a lighter green disc (uGreen = x,z,radius), dark below y=0
  const FS = `precision highp float;varying vec3 vN,vW;uniform vec3 uC,uCam,uFog,uL,uGreen;uniform float uE,uChk,uShadow,uSpec,uFogK,uAlpha;
void main(){if(uShadow>.5){gl_FragColor=vec4(.02,.03,.05,.3);return;}
vec3 n=normalize(vN);vec3 b=uC;
if(uChk>.5&&uChk<1.5&&n.y>.5){float c=mod(floor(vW.x*.5)+floor(vW.z*.5),2.);b*=mix(.88,1.,c);vec2 g=abs(fract(vW.xz*.5)-.5);b=mix(b,b*.72,step(.485,max(g.x,g.y)));}
if(uChk>1.5){if(vW.y<-.05){b*=.32;}else if(n.y>.5){float g=length(vW.xz-uGreen.xy);if(g<uGreen.z){b*=1.18;}else{b*=mix(.9,1.,mod(floor(vW.z*.25),2.));}}}
float d=max(dot(n,-uL),0.);float hemi=.5+.5*n.y;
vec3 col=b*(vec3(.16,.2,.28)+hemi*vec3(.22,.24,.27)+d*vec3(1.,.93,.82)*.8);
vec3 v=normalize(uCam-vW);vec3 h=normalize(v-uL);col+=uSpec*pow(max(dot(n,h),0.),36.)*vec3(.9,.9,.85)*.55;
col+=uSpec*.12*pow(1.-max(dot(n,v),0.),3.)*vec3(.5,.7,1.);
col=mix(col,uC*1.25,uE);
float f=1.-exp(-pow(length(vW-uCam)*uFogK,1.7));col=mix(col,uFog,clamp(f,0.,1.)*(1.-uE*.6));
gl_FragColor=vec4(col,uAlpha);}`;

  // ---- mesh generators (all convex & centred, so face normals point away from the origin) ----
  function boxTris() { const v = i => [(i & 1) - .5, ((i >> 1) & 1) - .5, ((i >> 2) & 1) - .5]; return [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]].flatMap(([a, b, c, d]) => [[v(a), v(b), v(c)], [v(a), v(c), v(d)]]); }
  function prismTris(n) { const t = [], r = i => [Math.cos(i / n * Math.PI * 2), Math.sin(i / n * Math.PI * 2)]; for (let i = 0; i < n; i++) { const [x0, z0] = r(i), [x1, z1] = r(i + 1), a = [x0, -.5, z0], b = [x1, -.5, z1], c = [x1, .5, z1], d = [x0, .5, z0]; t.push([a, b, c], [a, c, d], [[0, .5, 0], d, c], [[0, -.5, 0], a, b]); } return t; }
  function coneTris(n) { const t = [], r = i => [Math.cos(i / n * Math.PI * 2), Math.sin(i / n * Math.PI * 2)]; for (let i = 0; i < n; i++) { const [x0, z0] = r(i), [x1, z1] = r(i + 1); t.push([[0, .5, 0], [x0, -.5, z0], [x1, -.5, z1]], [[0, -.5, 0], [x1, -.5, z1], [x0, -.5, z0]]); } return t; }
  function icoTris(subd) {
    const p = (1 + Math.sqrt(5)) / 2, V = [[-1, p, 0], [1, p, 0], [-1, -p, 0], [1, -p, 0], [0, -1, p], [0, 1, p], [0, -1, -p], [0, 1, -p], [p, 0, -1], [p, 0, 1], [-p, 0, -1], [-p, 0, 1]].map(norm);
    let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]].map(f => f.map(i => V[i]));
    for (let s = 0; s < subd; s++) F = F.flatMap(([a, b, c]) => { const ab = norm(lerp(a, b, .5)), bc = norm(lerp(b, c, .5)), ca = norm(lerp(c, a, .5)); return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]; });
    return F;
  }
  YS.meshData = { boxTris, prismTris, coneTris, icoTris };

  // shared palette: games may add their own colours
  YS.palette = {
    fog: [0.075, 0.105, 0.16], metal: [0.23, 0.25, 0.29], orange: [1.0, 0.46, 0.1], joint: [0.62, 0.66, 0.7], dark: [0.12, 0.13, 0.15],
    eye: [0.35, 1.0, 0.92], eyeAngry: [1.0, 0.22, 0.18], eyeHappy: [1.0, 0.85, 0.3], white: [1, 1, 1], rock: [0.17, 0.2, 0.27],
    concrete: [0.74, 0.76, 0.79], turf: [0.36, 0.6, 0.34], crate: [0.36, 0.44, 0.55], under: [0.2, 0.23, 0.3], pole: [0.85, 0.87, 0.9],
  };

  YS.Gfx = function (canvas, opt = {}) {
    const gl = canvas.getContext('webgl', { antialias: true, stencil: true });
    if (!gl) return null;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw gl.getShaderInfoLog(o); return o; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog); gl.useProgram(prog);
    const U = {}; ['uM', 'uVP', 'uNM', 'uShadow', 'uL', 'uC', 'uCam', 'uFog', 'uE', 'uChk', 'uSpec', 'uGreen', 'uFogK', 'uAlpha'].forEach(n => U[n] = gl.getUniformLocation(prog, n));
    const aP = gl.getAttribLocation(prog, 'aP'), aN = gl.getAttribLocation(prog, 'aN');
    gl.enableVertexAttribArray(aP); gl.enableVertexAttribArray(aN);

    const g = { gl, canvas, W: 1, H: 1, light: norm(opt.light || [-0.45, -1, -0.3]), fog: opt.fog || YS.palette.fog, fogK: opt.fogK ?? 0.021, green: [0, 0, 0] };
    g.mesh = tris => {
      const d = [];
      for (const [a, b, c] of tris) { let n = norm(cross(sub(b, a), sub(c, a))); if (dot(n, add(add(a, b), c)) < 0) n = mul(n, -1); for (const v of [a, b, c]) d.push(...v, ...n); }
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW);
      return { buf, n: tris.length * 3 };
    };
    g.M = { box: g.mesh(boxTris()), hex: g.mesh(prismTris(6)), oct: g.mesh(prismTris(8)), ring: g.mesh(prismTris(16)), cone: g.mesh(coneTris(8)), ico0: g.mesh(icoTris(0)), ico1: g.mesh(icoTris(1)) };

    g.resize = () => {
      const d = Math.min(2, window.devicePixelRatio || 1);
      g.W = Math.round(canvas.clientWidth * d); g.H = Math.round(canvas.clientHeight * d);
      if (canvas.width !== g.W || canvas.height !== g.H) { canvas.width = g.W; canvas.height = g.H; }
      return g.W / g.H;
    };
    // a draw item: [mesh, modelMatrix, colour, {e: emissive 0..1, spec, chk, alpha}]
    g.draw = (mesh, m, c, o = {}) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
      gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(aN, 3, gl.FLOAT, false, 24, 12);
      gl.uniformMatrix4fv(U.uM, false, m); gl.uniformMatrix3fv(U.uNM, false, nmat(m));
      gl.uniform3fv(U.uC, c); gl.uniform1f(U.uE, o.e || 0); gl.uniform1f(U.uChk, o.chk || 0); gl.uniform1f(U.uSpec, o.spec || 0); gl.uniform1f(U.uAlpha, o.alpha ?? 1);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.n);
    };
    g.drawAll = items => { for (const it of items) g.draw(it[0], it[1], it[2], it[3]); };
    // start a frame with a camera (from YS.Camera)
    g.begin = cam => {
      gl.viewport(0, 0, g.W, g.H);
      gl.clearColor(g.fog[0], g.fog[1], g.fog[2], 1); gl.clearStencil(0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.uniformMatrix4fv(U.uVP, false, cam.VP); gl.uniform3fv(U.uCam, cam.eye); gl.uniform3fv(U.uFog, g.fog); gl.uniform3fv(U.uL, g.light);
      gl.uniform3fv(U.uGreen, g.green); gl.uniform1f(U.uFogK, g.fogK); gl.uniform1f(U.uShadow, 0);
    };
    // planar shadows on y=0 for a list of draw items (emissive items cast none); stencil stops double-darkening
    g.shadows = items => {
      gl.uniform1f(U.uShadow, 1); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR); gl.depthMask(false);
      for (const it of items) if (!(it[3] && it[3].e)) g.draw(it[0], it[1], it[2], it[3]);
      gl.depthMask(true); gl.disable(gl.STENCIL_TEST); gl.disable(gl.BLEND); gl.uniform1f(U.uShadow, 0);
    };
    // translucent pass helper
    g.blended = fn => { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); fn(); gl.depthMask(true); gl.disable(gl.BLEND); };
    return g;
  };

  // distant floating rocks for depth: returns draw items
  YS.decorRocks = (g, { count = 14, rMin = 32, rMax = 54, size = [1.5, 5.5], cx = 0, cz = 0, y = [-6, 6], seed = 7 } = {}) => {
    const R = YS.math.rng(seed), out = [];
    for (let i = 0; i < count; i++) {
      const a = i / count * Math.PI * 2 + R(), d = rMin + R() * (rMax - rMin), sc = size[0] + R() * (size[1] - size[0]);
      out.push([g.M.ico0, YS.math.model([sc * (1 + R()), 0, 0], [0, sc * (0.6 + R()), 0], [0, 0, sc * (1 + R())], [cx + Math.cos(a) * d, y[0] + R() * (y[1] - y[0]), cz + Math.sin(a) * d]), YS.palette.rock, { spec: 0.3 }]);
    }
    return out;
  };
})(globalThis.YS = globalThis.YS || {});
