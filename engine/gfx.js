// YS engine · gfx: raw WebGL1 renderer. One flat-shaded lit shader with fog, emissive,
// floor materials, paint finishes (metal, mirror via a generated cube map, iridescent, glitter), planar stencil shadows,
// and shadow maps (things shading each other and themselves, on any surface). Low-poly meshes are generated from code.
(function (YS) {
  const { add, sub, mul, dot, cross, norm, lerp, nmat } = YS.math;

  // vO: the vertex in the part's own frame, scaled to world size, so glitter flakes stick to the part as it moves
  // vS0, vS1: where the vertex lands in the two shadow maps (0: the fine one, 1: the wide one), nudged out along its
  // normal by a texel or two (uSI.y) so a lit face doesn't shade itself. vS2: in the lamp's map (a perspective one,
  // whose texels grow with distance from the lamp at uLP, so its nudge does too)
  const VS = `attribute vec3 aP,aN;uniform mat4 uM,uVP,uSV0,uSV1,uSV2;uniform mat3 uNM;uniform float uShadow;uniform vec3 uL;uniform vec4 uSI0,uSI1,uSI2,uLP;
varying vec3 vN,vW,vO,vS0,vS1;varying vec4 vS2;void main(){vec4 w=uM*vec4(aP,1.);if(uShadow>.5){w.xyz-=uL*((w.y-.015)/uL.y);}
vO=aP*vec3(length(uM[0].xyz),length(uM[1].xyz),length(uM[2].xyz));
vW=w.xyz;vN=uNM*aN;vec3 wn=normalize(vN);
vS0=(uSV0*vec4(w.xyz+wn*uSI0.y,1.)).xyz*.5+.5;vS1=(uSV1*vec4(w.xyz+wn*uSI1.y,1.)).xyz*.5+.5;
vS2=uSV2*vec4(w.xyz+wn*uSI2.y*length(w.xyz-uLP.xyz),1.);gl_Position=uVP*w;}`;
  // uChk: 0 plain · 1 lab grid checker · 2 mowed turf stripes with a lighter green disc (uGreen = x,z,radius), dark below y=0
  // · tiles in centimetre units, on any face: 3 floor tiles (30 cm) · 4 wall tiles (10 cm) · 5 ceiling panels (60 cm) · 6 wallpaper stripes (10 cm)
  // uFin (paint finish): 0 glossy · 1 metal (colour-tinted, soft reflections) · 2 mirror (sharp chrome reflections)
  // · 3 iridescent (thin-film hue shift with viewing angle, pearly). uGlit 1 = glitter flakes that twinkle.
  // shadow maps: uSI = (1 / map size, normal nudge, depth bias, on). pcf: how lit a point is, 0..1, from a 3x3-texel
  // tent of depth tests (bilinear at its edges) so shadow edges come out soft rather than stair-stepped.
  // uFill: how much of the main light still reaches what its shadow maps say is shaded (light bounced in from the sky).
  // The lamp (g.lamp): a spotlight pointing down from uLP.xyz, colour uLC (black: off), fading out with distance past
  // uLK.x and toward the edge of its cone (uLK.y, uLK.z: the cosines, from straight down, where it ends and is full);
  // its shadow map stores distance from the lamp over its reach (uLP.w = 1 / that).
  // Occlusion (g.occluders): up to 24 balls (xyz, radius) that shut out the sky's soft light near them, so a spider
  // sits on what it stands on even out of the sun: how much of the sky a ball hides from a surface, falling off with
  // the square of distance and with the angle off the surface's normal. uAOK: how dark that gets (0..1)
  const FS = `precision highp float;varying vec3 vN,vW,vO,vS0,vS1;varying vec4 vS2;uniform vec3 uC,uCam,uFog,uL,uGreen,uLC;uniform float uE,uChk,uShadow,uSpec,uFogK,uAlpha,uFin,uGlit,uT,uFill;
uniform samplerCube uEnv;uniform highp sampler2D uSM0,uSM1,uSM2;uniform vec4 uSI0,uSI1,uSI2,uLP,uLK;uniform vec4 uAO[24];uniform float uAON,uAOK;uniform sampler2D uSM3;uniform vec4 uSA,uSB;
float occl(vec3 n){float a=1.;for(int i=0;i<24;i++){if(float(i)>=uAON)break;vec3 r=uAO[i].xyz-vW;float l=length(r),R=uAO[i].w;
a*=1.-uAOK*clamp(max(dot(n,r/l),0.)*R*R/(l*l),0.,1.);}return a;}
float pcf(highp sampler2D m,vec3 s,vec4 I){vec2 t=s.xy/I.x-.5,f=fract(t),b=(floor(t)+.5)*I.x;float z=s.z-I.z,a=0.;
for(int i=0;i<4;i++){float wx=i==0?1.-f.x:i==3?f.x:1.;for(int j=0;j<4;j++){float wy=j==0?1.-f.y:j==3?f.y:1.;
a+=wx*wy*step(z,dot(texture2D(m,b+vec2(float(i)-1.,float(j)-1.)*I.x),vec4(255./4294967296.,255./16777216.,255./65536.,255./256.)));}}return a/9.;}
float sun(){float k=1.,w=0.;
if(uSI0.w>.5){vec2 e=min(vS0.xy,1.-vS0.xy);w=clamp(min(e.x,e.y)*14.,0.,1.)*step(vS0.z,1.);if(w>0.)k=pcf(uSM0,vS0,uSI0);}
if(w<1.&&uSI1.w>.5){vec2 e=min(vS1.xy,1.-vS1.xy);float c=1.;if(min(e.x,e.y)>0.&&vS1.z<1.)c=pcf(uSM1,vS1,uSI1);k=mix(c,k,w);}
return k;}
vec3 lamp(vec3 n,vec3 v,out float ls){ls=0.;if(uLC.r+uLC.g+uLC.b<=0.)return vec3(0.);
vec3 lv=uLP.xyz-vW;float ld=length(lv);lv/=ld;float ln=max(dot(n,lv),0.),cone=smoothstep(uLK.y,uLK.z,lv.y);if(ln*cone<=0.)return vec3(0.);
float k=1.;if(uSI2.w>.5&&vS2.w>0.){vec2 uv=vS2.xy/vS2.w*.5+.5;if(min(min(uv.x,uv.y),1.-max(uv.x,uv.y))>0.)k=pcf(uSM2,vec3(uv,ld*uLP.w),vec4(uSI2.x,0.,ld*uSI2.z,1.));}
float a=cone*k/(1.+ld*ld/(uLK.x*uLK.x));ls=a*pow(max(dot(n,normalize(v+lv)),0.),36.);return uLC*ln*a;}
vec3 h3(vec3 p){return fract(sin(vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6))))*43758.5453);}
void main(){if(uShadow>.5){gl_FragColor=vec4(.02,.03,.05,.3);return;}
vec3 n=normalize(vN);vec3 b=uC;
if(uChk>.5&&uChk<1.5&&n.y>.5){float c=mod(floor(vW.x*.5)+floor(vW.z*.5),2.);b*=mix(.88,1.,c);vec2 g=abs(fract(vW.xz*.5)-.5);b=mix(b,b*.72,step(.485,max(g.x,g.y)));}
if(uChk>2.5){float S=uChk<3.5?30.:uChk<4.5?10.:uChk<5.5?60.:10.;vec2 q=abs(n.y)>.5?vW.xz:abs(n.x)>.5?vW.zy:vW.xy;
if(uChk>5.5){b*=mix(.93,1.,mod(floor(q.x/S),2.));}else{float c=mod(floor(q.x/S)+floor(q.y/S),2.);b*=mix(uChk<3.5?.88:.97,1.,c);vec2 g=abs(fract(q/S)-.5);b=mix(b,b*(uChk<3.5?.72:.82),step(.5-.25/S,max(g.x,g.y)));}}
if(uChk>1.5&&uChk<2.5){if(vW.y<-.05){b*=.32;}else if(n.y>.5){float g=length(vW.xz-uGreen.xy);if(g<uGreen.z){b*=1.18;}else{b*=mix(.9,1.,mod(floor(vW.z*.25),2.));}}}
float ao=min(uAON>0.?occl(n):1.,uSA.w>0.?1.-uSA.w*(1.-texture2D(uSM3,gl_FragCoord.xy*uSB.xy).r):1.);
float d=max(dot(n,-uL),0.);float sh=d>0.?sun():1.;d*=uFill*ao+(1.-uFill)*sh;float hemi=.5+.5*n.y;
vec3 v=normalize(uCam-vW);float ls;vec3 lmp=lamp(n,v,ls);
vec3 lit=(vec3(.16,.2,.28)+hemi*vec3(.22,.24,.27))*ao+d*vec3(1.,.93,.82)*.8+lmp;
vec3 h=normalize(v-uL);float nv=max(dot(n,v),0.);float fr=pow(1.-nv,3.);
float sp=pow(max(dot(n,h),0.),36.)*sh+ls*.6;vec3 r=reflect(-v,n);
vec3 col;
if(uFin<.5){col=b*lit+uSpec*sp*vec3(.9,.9,.85)*.55+uSpec*.12*fr*vec3(.5,.7,1.);}
else if(uFin<1.5){vec3 env=textureCube(uEnv,r,2.5).rgb;
col=b*lit*.3+b*env*1.5+b*pow(max(dot(n,h),0.),18.)*1.4*sh+mix(b,vec3(1.),.5)*fr*.25;}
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

  // a shadow map's picture: how far the light reaches at each texel, 0..1 in base 256 across the four 8-bit channels
  // (w the top digit), each a whole number of 255ths so the GPU's rounding to 8 bits keeps it exact
  // (a lamp's map: distance from the lamp, times uLP.w = 1 / its reach)
  const DVS = `attribute vec3 aP;uniform mat4 uM,uLVP;uniform vec4 uLP;varying float vZ;void main(){vec4 w=uM*vec4(aP,1.),p=uLVP*w;
vZ=uLP.w>0.?length(w.xyz-uLP.xyz)*uLP.w:p.z*.5+.5;gl_Position=p;}`;
  const DFS = `precision highp float;varying float vZ;void main(){float v=clamp(vZ,0.,.99999);
vec4 r=vec4(fract(v*vec3(16777216.,65536.,256.)),v);r.yzw-=r.xyz/256.;gl_FragColor=r*(256./255.);}`;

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
    // both programs read a vertex's position from attribute 0, so a mesh draws in either
    const link = (vs, fs) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.bindAttribLocation(p, 0, 'aP'); gl.bindAttribLocation(p, 1, 'aN'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw gl.getProgramInfoLog(p); return p; };
    const prog = link(VS, FS); gl.useProgram(prog);
    const U = {}; ['uM', 'uVP', 'uNM', 'uShadow', 'uL', 'uC', 'uCam', 'uFog', 'uE', 'uChk', 'uSpec', 'uGreen', 'uFogK', 'uAlpha', 'uFin', 'uGlit', 'uT', 'uEnv', 'uSV0', 'uSV1', 'uSV2', 'uSI0', 'uSI1', 'uSI2', 'uSM0', 'uSM1', 'uSM2', 'uLP', 'uLC', 'uLK', 'uFill', 'uAO', 'uAON', 'uAOK', 'uSM3', 'uSA', 'uSB'].forEach(n => U[n] = gl.getUniformLocation(prog, n));
    const aP = 0, aN = 1;
    gl.enableVertexAttribArray(aP); gl.enableVertexAttribArray(aN);
    gl.uniform1i(U.uSM0, 1); gl.uniform1i(U.uSM1, 2); gl.uniform1i(U.uSM2, 3); gl.uniform1i(U.uSM3, 4); // texture units: 0 the env cube, 1-3 the shadow maps, 4 the screen's occlusion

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
      const d = Math.min(2, window.devicePixelRatio || 1) * YS.picture.res; // (the player's pick: picture.js)
      g.W = Math.max(1, Math.round(canvas.clientWidth * d)); g.H = Math.max(1, Math.round(canvas.clientHeight * d));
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
      const Lm = g.lamp, lm = Lm && Lm.map && Lm.map.VP && Lm.map.spot ? Lm.map : null;
      [g.sun.fine, g.sun.wide, lm].forEach((m, i) => {
        gl.uniform4fv(U['uSI' + i], m && m.VP ? [1 / m.size, m.nudge, m.bias, 1] : [1, 0, 0, 0]);
        if (m && m.VP) { gl.uniformMatrix4fv(U['uSV' + i], false, m.VP); gl.activeTexture(gl.TEXTURE1 + i); gl.bindTexture(gl.TEXTURE_2D, m.tex); }
      });
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1f(U.uFill, g.fill);
      const A = g.ssao, ao = A.k > 0 && A.ready === cam.VP; // worked out this frame, for this camera
      gl.uniform4fv(U.uSA, [0, 0, 0, ao ? A.k : 0]);
      if (ao) { gl.uniform4fv(U.uSB, [1 / g.W, 1 / g.H, 0, 0]); gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, A.a.tex); gl.activeTexture(gl.TEXTURE0); }
      const oc = g.occluders.slice(0, 24); gl.uniform1f(U.uAON, oc.length); gl.uniform1f(U.uAOK, g.aoK);
      if (oc.length) gl.uniform4fv(U.uAO, oc.flat());
      gl.uniform3fv(U.uLC, Lm ? Lm.c : [0, 0, 0]);
      if (Lm) { gl.uniform4fv(U.uLP, [...Lm.p, lm ? 1 / lm.far : 0]); gl.uniform4fv(U.uLK, [Lm.reach, Math.cos(Lm.cone[1]), Math.cos(Lm.cone[0]), 0]); }
    };
    // ---- shadow maps: the scene as the light sees it, so things shade each other and themselves on any surface ----
    // g.sun = {fine, wide}: two maps that g.begin hands the shader (either may be null). fine: a small sharp box round
    // the action; wide: a big soft one over the whole scene, used outside the fine one. Each is a g.shadowMap(size):
    //   m.render(items, box)   draw the casters' depths as the light sees them, before g.begin; box: g.lightBox(...)
    // A caster with o.e >= 0.5 (a glow) or o.noCast casts none; anything with alpha under 0.5 neither.
    // g.fill: how much of the main light reaches what its shadow maps shade (0: none; light bounced in from the sky).
    // g.lamp = {p, c, reach, cone: [full, edge] (radians from straight down), map}: a spotlight hanging at p pointing
    // down, colour c (black: off), fading with distance past reach; map (optional): its m.renderSpot(...) shadows
    // g.occluders: [[x, y, z, radius], ...] (up to 24) that darken the soft light near them; g.aoK: how much (0..1)
    // g.noMaps(): the player picked simple shadows (picture.js): gives the maps' memory back; g.sun.tried says whether
    // they've been made, so they come back when it's false again
    g.noMaps = () => {
      if (YS.picture.shadows !== 'simple') return false;
      const s = g.sun; for (const k of ['fine', 'wide', 'lamp']) if (s[k]) s[k].free();
      s.fine = s.wide = s.lamp = null; s.tried = false; g.ssao.ready = null;
      return true;
    };
    g.sun = { fine: null, wide: null, lamp: null, tried: false }; g.fill = 0; g.lamp = null; g.occluders = []; g.aoK = 0.8;
    const dprog = link(DVS, DFS), DU = { uM: gl.getUniformLocation(dprog, 'uM'), uLVP: gl.getUniformLocation(dprog, 'uLVP'), uLP: gl.getUniformLocation(dprog, 'uLP') };
    const big = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
    // the light's own axes: x, y across its view, z back toward it
    const sunAxes = () => { const z = mul(g.light, -1), x = norm(cross(Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], z)); return { x, y: cross(z, x), z }; };
    // the light's view box round an axis-aligned box (min, max): {c, r: half its width, d: half its depth}
    g.lightBox = (min, max, pad = 0) => {
      const A = sunAxes(), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < 8; i++) { const p = [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]]; [A.x, A.y, A.z].forEach((a, k) => { const v = dot(a, p); lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); }); }
      const m = lerp(lo, hi, 0.5), c = add(add(mul(A.x, m[0]), mul(A.y, m[1])), mul(A.z, m[2]));
      return { c, r: Math.max(hi[0] - lo[0], hi[1] - lo[1]) / 2 + pad, d: (hi[2] - lo[2]) / 2 + pad };
    };
    g.shadowMap = (size = 2048, high = size) => {
      size = Math.min(size, big); high = Math.min(high, big);
      const tex = gl.createTexture(); gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, high, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
      // depth+stencil: the only WebGL1 renderbuffer with more than 16 bits of depth (a camera's view needs them)
      const depth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_STENCIL, size, high);
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) { gl.deleteTexture(tex); gl.deleteRenderbuffer(depth); gl.deleteFramebuffer(fb); return null; }
      const m = { size, high, tex, fb, VP: null, nudge: 0, bias: 0 };
      m.free = () => { gl.deleteTexture(tex); gl.deleteRenderbuffer(depth); gl.deleteFramebuffer(fb); };
      const draw = (items, lp) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, size, high);
        gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.useProgram(dprog); gl.uniformMatrix4fv(DU.uLVP, false, m.VP); gl.uniform4fv(DU.uLP, lp);
        for (const it of items) {
          const o = it[3] || {}; if ((o.e || 0) >= 0.5 || o.noCast || (o.alpha ?? 1) < 0.5) continue;
          gl.bindBuffer(gl.ARRAY_BUFFER, it[0].buf);
          gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(aN, 3, gl.FLOAT, false, 24, 12);
          gl.uniformMatrix4fv(DU.uM, false, it[1]); gl.drawArrays(gl.TRIANGLES, 0, it[0].n);
        }
        gl.useProgram(prog); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return m;
      };
      // a lamp's shadows: a perspective map looking straight down from p, half: its half-angle, far: how far it reaches
      m.renderSpot = (items, { p, half, far }) => {
        const tx = 2 * Math.tan(half) / size; // a texel's width, per cm from the lamp
        m.VP = YS.math.mm(YS.math.persp(2 * half, 1, 0.5, far), YS.math.look(p, add(p, [0, -1, 0]), [0, 0, 1]).m);
        m.spot = true; m.far = far; m.nudge = 2 * tx; m.bias = 1.5 * tx / far;
        return draw(items, [...p, 1 / far]);
      };
      m.draw = draw;
      m.render = (items, { c, r, d }) => {
        const A = sunAxes(), t = 2 * r / size;
        // slide the box by whole texels only, so shadow edges don't crawl as it follows something around
        const sx = dot(A.x, c), sy = dot(A.y, c);
        c = add(c, add(mul(A.x, Math.round(sx / t) * t - sx), mul(A.y, Math.round(sy / t) * t - sy)));
        const e = add(c, mul(A.z, d)), V = YS.math.look(e, c, A.y).m;
        const O = [1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -1 / d, 0, 0, 0, -1, 1]; // orthographic: depth 0..2d from the eye
        m.VP = YS.math.mm(O, V); m.spot = false; m.nudge = 1.5 * t; m.bias = t / (2 * d); // the soft filter reads 2 texels out: clear that much slope
        return draw(items, [0, 0, 0, 0]);
      };
      return m;
    };
    // ---- screen-space occlusion: everything shading the soft light in its nooks (corners, under the mug, where a
    // leg meets the floor), moving things too. g.viewDepth(items, cam), after cam.update and before g.begin: draws the
    // camera's view as distances at half size; then for each of its pixels, the surface there (and its slope, from its
    // neighbours) tries a dozen points in the half ball over it and counts those something on screen is in front of;
    // then a blur that keeps to one surface (it skips pixels much nearer or further) smooths that out. The main shader
    // takes it off the sky's soft light. g.ssao: {k: how dark (0: off), c: contrast (how few blocked points make it dark), r: [radius per unit from the camera, least,
    // most]}. Keep r[0] at 0, a radius fixed in the world: one that grows with distance gives far things big dark
    // halos that shrink away as you walk up to them
    g.ssao = { k: 0, c: 2, r: [0, 0.6, 0.6], d: null, a: null, b: null, ready: null };
    const QVS = `attribute vec2 aP;varying vec2 vU;void main(){vU=aP*.5+.5;gl_Position=vec4(aP,0.,1.);}`;
    const DEP = `precision highp float;varying vec2 vU;uniform highp sampler2D uD;uniform vec2 uPx;uniform float uFar;
float dep(vec2 u){return dot(texture2D(uD,u),vec4(255./4294967296.,255./16777216.,255./65536.,255./256.))*uFar;}`;
    const AOFS = DEP + `uniform vec3 uEye,uX,uY,uZ;uniform vec2 uTan;uniform vec4 uR;uniform mat4 uVP;
vec3 ray(vec2 u){vec2 q=u*2.-1.;return normalize(-uZ+uX*(q.x*uTan.x)+uY*(q.y*uTan.y));}
vec3 pos(vec2 u){return uEye+ray(u)*dep(u);}
void main(){float D=dep(vU);if(D>=uFar*.999){gl_FragColor=vec4(1.);return;}
vec3 p=uEye+ray(vU)*D,l=pos(vU-vec2(uPx.x,0.)),r=pos(vU+vec2(uPx.x,0.)),b=pos(vU-vec2(0.,uPx.y)),t=pos(vU+vec2(0.,uPx.y));
vec3 dx=length(r-p)<length(p-l)?r-p:p-l,dy=length(t-p)<length(p-b)?t-p:p-b,n=normalize(cross(dx,dy));if(dot(n,uEye-p)<0.)n=-n;
float R=clamp(D*uR.x,uR.y,uR.z),o=0.;vec3 tg=normalize(cross(n,abs(n.y)<.9?vec3(0.,1.,0.):vec3(1.,0.,0.))),bt=cross(n,tg);
vec2 g=mod(floor(gl_FragCoord.xy),4.);float a0=6.2832*(g.x*4.+g.y+.5)/16.*2.3;
for(int i=0;i<12;i++){float fi=float(i),a=a0+fi*2.3999632,rr=sqrt((fi+.5)/12.),k=(fi+1.)/12.;
vec3 s=p+n*(R*.04)+(tg*(cos(a)*rr)+bt*(sin(a)*rr)+n*sqrt(1.-rr*rr))*(R*(.15+.85*k*k));
vec4 c=uVP*vec4(s,1.);if(c.w<=0.)continue;vec2 uv=c.xy/c.w*.5+.5;if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.)continue;
float dz=length(s-uEye)-dep(uv);o+=smoothstep(R*.02+D*.003,R*.08+D*.006,dz)*(1.-smoothstep(R,R*2.5,dz));}
gl_FragColor=vec4(vec3(clamp(1.-o/12.*uR.w,0.,1.)),1.);}`;
    const BLFS = DEP + `uniform sampler2D uA;uniform vec2 uDir;
void main(){float dc=dep(vU),s=0.,w=0.;for(int i=-4;i<=4;i++){vec2 u=vU+uDir*uPx*float(i);float di=dep(u);
float wi=(1.-abs(float(i))/5.)*exp(-abs(di-dc)/(dc*.015+.02));s+=texture2D(uA,u).r*wi;w+=wi;}gl_FragColor=vec4(vec3(s/w),1.);}`;
    const qprog = (fs, names) => { const p = link(QVS, fs), u = {}; for (const n of ['uD', 'uPx', 'uFar', ...names]) u[n] = gl.getUniformLocation(p, n); return { p, u }; };
    const AOP = qprog(AOFS, ['uEye', 'uX', 'uY', 'uZ', 'uTan', 'uR', 'uVP']), BLP = qprog(BLFS, ['uA', 'uDir']);
    const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    // one full-screen pass of program P into target m, reading the camera's distances (unit 5) and maybe texture tex (unit 6)
    const pass = (P, m, set, tex) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, m.fb); gl.viewport(0, 0, m.size, m.high); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      gl.useProgram(P.p); gl.disableVertexAttribArray(aN); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.vertexAttribPointer(aP, 2, gl.FLOAT, false, 8, 0);
      const A = g.ssao;
      gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, A.d.tex); gl.uniform1i(P.u.uD, 5);
      if (tex) { gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(P.u.uA, 6); }
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform2f(P.u.uPx, 1 / m.size, 1 / m.high); gl.uniform1f(P.u.uFar, A.d.far); set(P.u);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.enableVertexAttribArray(aN); gl.enable(gl.DEPTH_TEST); gl.useProgram(prog); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    };
    g.viewDepth = (items, cam, scale = 0.5) => {
      const w = Math.max(1, Math.round(g.W * scale)), h = Math.max(1, Math.round(g.H * scale)), A = g.ssao;
      A.ready = null;
      if (A.k <= 0 || YS.picture.shadows !== 'best') return;
      if (!A.d || A.d.size !== w || A.d.high !== h) {
        for (const k of ['d', 'a', 'b']) { if (A[k]) A[k].free(); A[k] = g.shadowMap(w, h); }
        for (const k of ['a', 'b']) if (A[k]) { gl.bindTexture(gl.TEXTURE_2D, A[k].tex); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); }
        gl.bindTexture(gl.TEXTURE_2D, null);
      }
      if (!A.d || !A.a || !A.b) return;
      A.d.VP = cam.VP; A.d.far = cam.far; A.d.draw(items, [...cam.eye, 1 / cam.far]);
      const B = cam.basis, ty = Math.tan(cam.fov / 2);
      pass(AOP, A.a, u => {
        gl.uniform3fv(u.uEye, cam.eye); gl.uniform3fv(u.uX, B.x); gl.uniform3fv(u.uY, B.y); gl.uniform3fv(u.uZ, B.z);
        gl.uniform2f(u.uTan, ty * cam.aspect, ty); gl.uniform4f(u.uR, A.r[0], A.r[1], A.r[2], A.c); gl.uniformMatrix4fv(u.uVP, false, cam.VP);
      });
      pass(BLP, A.b, u => gl.uniform2f(u.uDir, 1, 0), A.a.tex);
      pass(BLP, A.a, u => gl.uniform2f(u.uDir, 0, 1), A.b.tex);
      A.ready = cam.VP;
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

  // ---- a game's light in a few lines: sun shadows (a sharp map round the focus, a soft one over the whole scene),
  // light from the sky in the shade, and screen-space occlusion in every nook. Make once, then each frame after
  // cam.update and before g.begin:
  //   const light = YS.Lighting(g, {fine: 4});
  //   if (!light.frame(cam, spiderCentre, casters, drawn)) g.shadows(parts); // false: no shadow maps (the GPU can't, or the player picked simple), old shadows
  // casters: draw items that throw shadows (an item with o.far, like YS.decorRocks', never does); drawn: what the
  // camera sees (default casters), for the occlusion. Options:
  //   fine: half-width of the sharp map round the focus (world units)
  //   wide: half-width of the soft one, following the focus too (a scene with no edge); without it, it's fitted round
  //     the casters the first frame (plus `up` above them, for things that fly)
  //   fill (0.5): how much sunlight still gets into the shade; ao (0.7): how dark nooks get; aoR: g.ssao.r; size: texels
  YS.Lighting = function (g, o = {}) {
    const { add, sub, mul, dot } = YS.math, L = { box: null };
    g.fill = o.fill ?? 0.5; g.ssao.k = o.ao ?? 0.7; g.ssao.r = o.aoR || [0, 0.6, 0.6];
    const bounds = items => { // a box round draw items (their meshes all fit in a unit ball)
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const [, m] of items) for (let k = 0; k < 3; k++) {
        const e = Math.abs(m[k]) + Math.abs(m[4 + k]) + Math.abs(m[8 + k]); lo[k] = Math.min(lo[k], m[12 + k] - e); hi[k] = Math.max(hi[k], m[12 + k] + e);
      }
      return [lo, hi];
    };
    // where a box of the light's, as deep as `box`, sits round point p
    const at = (p, box) => sub(p, mul(g.light, dot(g.light, sub(p, box.c))));
    L.frame = (cam, focus, casters, drawn = casters) => {
      if (g.noMaps()) return false;
      const sun = g.sun;
      if (!sun.tried) { sun.tried = true; sun.wide = g.shadowMap(o.size || 2048); sun.fine = g.shadowMap(o.size || 2048); }
      if (!sun.wide || !sun.fine) { sun.fine = sun.wide = null; return false; }
      const cast = casters.filter(it => !(it[3] && it[3].far));
      if (o.wide) L.box = { c: focus, r: o.wide, d: o.depth || o.wide };
      else if (!L.box) { const [lo, hi] = bounds(cast); hi[1] += o.up ?? 20; L.box = g.lightBox(lo, hi, 1); }
      sun.wide.render(cast, L.box);
      sun.fine.render(cast, { c: at(focus, L.box), r: o.fine || 4, d: L.box.d });
      g.viewDepth(drawn, cam);
      return true;
    };
    return L;
  };

  // distant floating rocks for depth: returns draw items (o.far: too far off to shade anything)
  YS.decorRocks = (g, { count = 14, rMin = 32, rMax = 54, size = [1.5, 5.5], cx = 0, cz = 0, y = [-6, 6], seed = 7 } = {}) => {
    const R = YS.math.rng(seed), out = [];
    for (let i = 0; i < count; i++) {
      const a = i / count * Math.PI * 2 + R(), d = rMin + R() * (rMax - rMin), sc = size[0] + R() * (size[1] - size[0]);
      out.push([g.M.ico0, YS.math.model([sc * (1 + R()), 0, 0], [0, sc * (0.6 + R()), 0], [0, 0, sc * (1 + R())], [cx + Math.cos(a) * d, y[0] + R() * (y[1] - y[0]), cz + Math.sin(a) * d]), YS.palette.rock, { spec: 0.3, far: true }]);
    }
    return out;
  };
})(globalThis.YS = globalThis.YS || {});
