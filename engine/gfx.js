// YS engine · gfx: raw WebGL1 renderer. One flat-shaded lit shader with fog, emissive,
// floor materials, paint finishes (metal, mirror via a generated cube map, iridescent, glitter), planar stencil shadows. Low-poly meshes are generated from code.
(function (YS) {
  const { add, sub, mul, dot, cross, norm, lerp, nmat } = YS.math;

  // vO: the vertex in the part's own frame, scaled to world size, so glitter flakes stick to the part as it moves
  const VS = `attribute vec3 aP,aN;uniform mat4 uM,uVP;uniform mat3 uNM;uniform float uShadow;uniform vec3 uL;
varying vec3 vN,vW,vO;void main(){vec4 w=uM*vec4(aP,1.);if(uShadow>.5){w.xyz-=uL*((w.y-.015)/uL.y);}
vO=aP*vec3(length(uM[0].xyz),length(uM[1].xyz),length(uM[2].xyz));
vW=w.xyz;vN=uNM*aN;gl_Position=uVP*w;}`;
  // uChk: 0 plain · 1 lab grid checker · 2 mowed turf stripes with a lighter green disc (uGreen = x,z,radius), dark below y=0
  // · tiles in centimetre units, on any face: 3 floor tiles (30 cm) · 4 wall tiles (10 cm) · 5 ceiling panels (60 cm) · 6 wallpaper stripes (10 cm)
  // uFin (paint finish): 0 glossy · 1 metal (colour-tinted, soft reflections) · 2 mirror (sharp chrome reflections)
  // · 3 iridescent (thin-film hue shift with viewing angle, pearly). uGlit 1 = glitter flakes that twinkle.
  const FS = `precision highp float;varying vec3 vN,vW,vO;uniform vec3 uC,uCam,uFog,uL,uGreen;uniform float uE,uChk,uShadow,uSpec,uFogK,uAlpha,uFin,uGlit,uT;
uniform samplerCube uEnv;
vec3 h3(vec3 p){return fract(sin(vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6))))*43758.5453);}
void main(){if(uShadow>.5){gl_FragColor=vec4(.02,.03,.05,.3);return;}
vec3 n=normalize(vN);vec3 b=uC;
if(uChk>.5&&uChk<1.5&&n.y>.5){float c=mod(floor(vW.x*.5)+floor(vW.z*.5),2.);b*=mix(.88,1.,c);vec2 g=abs(fract(vW.xz*.5)-.5);b=mix(b,b*.72,step(.485,max(g.x,g.y)));}
if(uChk>2.5){float S=uChk<3.5?30.:uChk<4.5?10.:uChk<5.5?60.:10.;vec2 q=abs(n.y)>.5?vW.xz:abs(n.x)>.5?vW.zy:vW.xy;
if(uChk>5.5){b*=mix(.93,1.,mod(floor(q.x/S),2.));}else{float c=mod(floor(q.x/S)+floor(q.y/S),2.);b*=mix(uChk<3.5?.88:.97,1.,c);vec2 g=abs(fract(q/S)-.5);b=mix(b,b*(uChk<3.5?.72:.82),step(.5-.25/S,max(g.x,g.y)));}}
if(uChk>1.5&&uChk<2.5){if(vW.y<-.05){b*=.32;}else if(n.y>.5){float g=length(vW.xz-uGreen.xy);if(g<uGreen.z){b*=1.18;}else{b*=mix(.9,1.,mod(floor(vW.z*.25),2.));}}}
float d=max(dot(n,-uL),0.);float hemi=.5+.5*n.y;
vec3 lit=vec3(.16,.2,.28)+hemi*vec3(.22,.24,.27)+d*vec3(1.,.93,.82)*.8;
vec3 v=normalize(uCam-vW);vec3 h=normalize(v-uL);float nv=max(dot(n,v),0.);float fr=pow(1.-nv,3.);
float sp=pow(max(dot(n,h),0.),36.);vec3 r=reflect(-v,n);
vec3 col;
if(uFin<.5){col=b*lit+uSpec*sp*vec3(.9,.9,.85)*.55+uSpec*.12*fr*vec3(.5,.7,1.);}
else if(uFin<1.5){vec3 env=textureCube(uEnv,r,2.5).rgb;
col=b*lit*.3+b*env*1.5+b*pow(max(dot(n,h),0.),18.)*1.4+mix(b,vec3(1.),.5)*fr*.25;}
else if(uFin<2.5){vec3 env=textureCube(uEnv,r).rgb;
vec3 tn=b/max(max(b.r,max(b.g,b.b)),.05);col=env*mix(vec3(1.),tn,.75)*1.1+b*lit*.08+sp*vec3(1.2);}
else{float a=1.-nv;vec3 ir=.5+.5*cos(6.2832*(a*1.5+dot(vO,vec3(.9,.6,.3))+vec3(0.,.33,.67)));
ir=mix(ir,vec3(1.),.3);vec3 pb=mix(mix(b,ir,.35+.3*a),vec3(1.),.1);vec3 env=textureCube(uEnv,r,1.5).rgb;
col=pb*(lit*.85+.3)+env*ir*(.1+.45*fr)+sp*vec3(.9)*.8;}
if(uGlit>.5){vec3 q=vO*42.;vec3 c=floor(q);vec3 k=h3(c);
float dd=length(fract(q)-(.25+.5*k));vec3 gn=normalize(n+(h3(c+17.)-.5)*1.8);
float tw=.45+pow(max(dot(reflect(-v,gn),-uL),0.),10.)+pow(max(dot(gn,v),0.),30.)*.8+pow(.5+.5*sin(uT*4.+k.x*60.),24.);
col+=smoothstep(.36,.14,dd)*step(.3,k.y)*tw*mix(vec3(1.),b+.3,.35)*1.5;}
col=mix(col,uC*1.25,uE);
float f=1.-exp(-pow(length(vW-uCam)*uFogK,1.7));col=mix(col,uFog,clamp(f,0.,1.)*(1.-uE*.6));
gl_FragColor=vec4(col,uAlpha);}`;

  // a made-up photo studio for shiny paint to reflect: bright sky, a hot sun where the scene light comes from,
  // an orange and a cyan softbox in the arcade colours, a horizon glow and a dark floor in the scene's fog colour.
  function envColour(D, light, fog) {
    const y = D[1], s = Math.max(0, -dot(D, light));
    let c = y > 0 ? lerp([0.5, 0.62, 0.8], [0.2, 0.32, 0.62], Math.pow(y, 0.6)) : lerp([0.34, 0.36, 0.42], lerp(fog, [0.1, 0.1, 0.12], 0.5), Math.min(1, -y * 3));
    c = add(c, mul([1, 0.95, 0.85], Math.pow(s, 60) * 3 + Math.pow(s, 6) * 0.35));
    const box = (dir, col, w) => { const k = dot(D, norm(dir)); return k > w ? mul(col, Math.min(1, (k - w) / 0.03) * 1.4) : [0, 0, 0]; };
    c = add(c, box([1, 0.25, -0.6], [1, 0.55, 0.2], 0.93));
    c = add(c, box([-0.9, 0.3, 0.7], [0.3, 1, 0.92], 0.94));
    c = add(c, mul([1, 0.9, 0.95], Math.exp(-y * y * 140) * 0.45));
    return c;
  }
  function envCube(gl, light, fog, S = 128) {
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
    // face direction from pixel (u, v in -1..1, v down), in the cube map's own conventions
    const faces = [u => [1, -u[1], -u[0]], u => [-1, -u[1], u[0]], u => [u[0], 1, u[1]], u => [u[0], -1, -u[1]], u => [u[0], -u[1], 1], u => [-u[0], -u[1], -1]];
    faces.forEach((fd, i) => {
      const px = new Uint8Array(S * S * 4);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const c = envColour(norm(fd([(x + 0.5) / S * 2 - 1, (y + 0.5) / S * 2 - 1])), light, fog), o = (y * S + x) * 4;
        for (let j = 0; j < 3; j++) px[o + j] = Math.max(0, Math.min(255, Math.round(c[j] / (1 + c[j] * 0.25) * 255)));
        px[o + 3] = 255;
      }
      gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, 0, gl.RGBA, S, S, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
    });
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return tex;
  }

  // ---- mesh generators (all convex & centred, so face normals point away from the origin) ----
  function boxTris() { const v = i => [(i & 1) - .5, ((i >> 1) & 1) - .5, ((i >> 2) & 1) - .5]; return [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]].flatMap(([a, b, c, d]) => [[v(a), v(b), v(c)], [v(a), v(c), v(d)]]); }
  function prismTris(n) { const t = [], r = i => [Math.cos(i / n * Math.PI * 2), Math.sin(i / n * Math.PI * 2)]; for (let i = 0; i < n; i++) { const [x0, z0] = r(i), [x1, z1] = r(i + 1), a = [x0, -.5, z0], b = [x1, -.5, z1], c = [x1, .5, z1], d = [x0, .5, z0]; t.push([a, b, c], [a, c, d], [[0, .5, 0], d, c], [[0, -.5, 0], a, b]); } return t; }
  // a cup: a 16-sided prism (as prismTris) hollowed from the top. k: the inside's radius over the outside's, f: how
  // high the inside's floor is (0..1, of the height). Its triangles carry their normals (the inside faces in)
  function cupTris(k, f, n = 16) {
    const t = [], r = i => [Math.cos(i / n * Math.PI * 2), Math.sin(i / n * Math.PI * 2)], yf = f - .5;
    for (let i = 0; i < n; i++) {
      const [x0, z0] = r(i), [x1, z1] = r(i + 1), [xm, zm] = r(i + .5), o = [xm, 0, zm], ins = [-xm, 0, -zm], up = [0, 1, 0], dn = [0, -1, 0];
      const A = (x, z, y, s = 1) => [x * s, y, z * s];
      t.push([A(x0, z0, -.5), A(x1, z1, -.5), A(x1, z1, .5), o], [A(x0, z0, -.5), A(x1, z1, .5), A(x0, z0, .5), o]); // outside
      t.push([A(x0, z0, yf, k), A(x1, z1, .5, k), A(x1, z1, yf, k), ins], [A(x0, z0, yf, k), A(x0, z0, .5, k), A(x1, z1, .5, k), ins]); // inside
      t.push([A(x0, z0, .5, k), A(x0, z0, .5), A(x1, z1, .5), up], [A(x0, z0, .5, k), A(x1, z1, .5), A(x1, z1, .5, k), up]); // the rim
      t.push([[0, yf, 0], A(x1, z1, yf, k), A(x0, z0, yf, k), up], [[0, -.5, 0], A(x0, z0, -.5), A(x1, z1, -.5), dn]); // inside floor, bottom
    }
    return t;
  }
  function coneTris(n) { const t = [], r = i => [Math.cos(i / n * Math.PI * 2), Math.sin(i / n * Math.PI * 2)]; for (let i = 0; i < n; i++) { const [x0, z0] = r(i), [x1, z1] = r(i + 1); t.push([[0, .5, 0], [x0, -.5, z0], [x1, -.5, z1]], [[0, -.5, 0], [x1, -.5, z1], [x0, -.5, z0]]); } return t; }
  function icoTris(subd) {
    const p = (1 + Math.sqrt(5)) / 2, V = [[-1, p, 0], [1, p, 0], [-1, -p, 0], [1, -p, 0], [0, -1, p], [0, 1, p], [0, -1, -p], [0, 1, -p], [p, 0, -1], [p, 0, 1], [-p, 0, -1], [-p, 0, 1]].map(norm);
    let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]].map(f => f.map(i => V[i]));
    for (let s = 0; s < subd; s++) F = F.flatMap(([a, b, c]) => { const ab = norm(lerp(a, b, .5)), bc = norm(lerp(b, c, .5)), ca = norm(lerp(c, a, .5)); return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]; });
    return F;
  }
  YS.meshData = { boxTris, prismTris, cupTris, coneTris, icoTris };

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
    const U = {}; ['uM', 'uVP', 'uNM', 'uShadow', 'uL', 'uC', 'uCam', 'uFog', 'uE', 'uChk', 'uSpec', 'uGreen', 'uFogK', 'uAlpha', 'uFin', 'uGlit', 'uT', 'uEnv'].forEach(n => U[n] = gl.getUniformLocation(prog, n));
    const aP = gl.getAttribLocation(prog, 'aP'), aN = gl.getAttribLocation(prog, 'aN');
    gl.enableVertexAttribArray(aP); gl.enableVertexAttribArray(aN);

    const g = { gl, canvas, W: 1, H: 1, light: norm(opt.light || [-0.45, -1, -0.3]), fog: opt.fog || YS.palette.fog, fogK: opt.fogK ?? 0.021, green: [0, 0, 0] };
    g.mesh = tris => {
      const d = [];
      // a triangle may bring its own normal, [a, b, c, n] (a shape that isn't convex: a cup's inside faces in)
      for (const [a, b, c, n0] of tris) { let n = n0 || norm(cross(sub(b, a), sub(c, a))); if (!n0 && dot(n, add(add(a, b), c)) < 0) n = mul(n, -1); for (const v of [a, b, c]) d.push(...v, ...n); }
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW);
      return { buf, n: tris.length * 3 };
    };
    gl.activeTexture(gl.TEXTURE0); envCube(gl, g.light, g.fog); gl.uniform1i(U.uEnv, 0);
    g.M = { box: g.mesh(boxTris()), hex: g.mesh(prismTris(6)), oct: g.mesh(prismTris(8)), ring: g.mesh(prismTris(16)), cone: g.mesh(coneTris(8)), ico0: g.mesh(icoTris(0)), ico1: g.mesh(icoTris(1)) };

    g.resize = () => {
      const d = Math.min(2, window.devicePixelRatio || 1);
      g.W = Math.round(canvas.clientWidth * d); g.H = Math.round(canvas.clientHeight * d);
      if (canvas.width !== g.W || canvas.height !== g.H) { canvas.width = g.W; canvas.height = g.H; }
      return g.W / g.H;
    };
    // a draw item: [mesh, modelMatrix, colour, {e: emissive 0..1, spec, chk, alpha, fin, glit}]
    // fin/glit (paint finish, glitter) default to the colour's own: YS.look tags painted colours with them
    g.draw = (mesh, m, c, o = {}) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
      gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(aN, 3, gl.FLOAT, false, 24, 12);
      gl.uniformMatrix4fv(U.uM, false, m); gl.uniformMatrix3fv(U.uNM, false, nmat(m));
      gl.uniform3fv(U.uC, c); gl.uniform1f(U.uE, o.e || 0); gl.uniform1f(U.uChk, o.chk || 0); gl.uniform1f(U.uSpec, o.spec || 0); gl.uniform1f(U.uAlpha, o.alpha ?? 1);
      gl.uniform1f(U.uFin, o.fin ?? c.fin ?? 0); gl.uniform1f(U.uGlit, o.glit ?? c.glit ?? 0);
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
      gl.uniform3fv(U.uGreen, g.green); gl.uniform1f(U.uFogK, g.fogK); gl.uniform1f(U.uShadow, 0); gl.uniform1f(U.uT, performance.now() / 1000 % 1000);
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
