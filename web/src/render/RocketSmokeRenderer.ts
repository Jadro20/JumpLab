import * as THREE from 'three';
import { PROJ_KIND_ROCKET, RunTrack } from '../engine/RunTrack';

export type RocketSmokeColorMode = 'tf2' | 'runner' | 'custom' | 'rainbow';

export interface RocketSmokeConfig {
  enabled: boolean;
  colorMode: RocketSmokeColorMode;
  customColorHex: string;
  opacity: number; // 0.2 .. 1.0
  scale: number; // 0.5 .. 2.0
  xray: boolean;
}

const MAX_PUFFS = 1536;

const TF2_SMOKE_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aAge;
  attribute float aSeed;

  uniform float uProjScale;
  uniform float uPlume;
  uniform float uRocketView;

  varying float vAlpha;
  varying float vAge;
  varying float vSeed;
  varying float vCamFade;

  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    float dist = max(1.0, -mvPos.z);
    vAlpha = aAlpha;
    vAge = aAge;
    vSeed = aSeed;
    // Gently fade puffs within 45u of camera so smoke never blinds first-person POV
    vCamFade = smoothstep(14.0, 52.0, dist);
    gl_PointSize = clamp((aSize * uProjScale) / dist, 3.0, 168.0);
    if (uPlume > 0.5) {
      // The over-shoulder camera sees the first few puffs before their normal fade-in ends.
      vAlpha = max(vAlpha, 0.25 * uRocketView * (1.0 - smoothstep(0.0, 0.04, aAge)));
      vCamFade = mix(vCamFade, smoothstep(5.0, 28.0, length(mvPos.xyz)), uRocketView);
      vAlpha *= mix(1.5, 2.2, uRocketView);
      gl_PointSize = min(192.0, gl_PointSize * 1.2);
    }
    gl_Position = projectionMatrix * mvPos;
  }
`;

const TF2_SMOKE_FRAG = /* glsl */ `
  uniform float uPlume;
  uniform float uRocketView;
  uniform float uColorMode; // 0 = tf2 classic, 1 = runner color, 2 = custom color, 3 = rainbow
  uniform vec3 uRunnerColor;
  uniform vec3 uCustomColor;
  uniform float uOpacity;
  uniform float uTime;

  varying float vAlpha;
  varying float vAge;
  varying float vSeed;
  varying float vCamFade;

  vec3 hsv2rgb(vec3 c) {
    vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
    return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
  }

  void main() {
    float baseA = vAlpha * vCamFade * uOpacity;
    if (baseA <= 0.004) discard;

    vec2 p = gl_PointCoord - 0.5;
    float ang = vSeed * 6.28318 + vAge * (1.5 + vSeed * 0.9);
    float ca = cos(ang);
    float sa = sin(ang);
    vec2 rp = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);

    // Soft overlapping multi-lobe billowing cloud puff (authentic TF2 smoke_cloud look)
    float d0 = length(rp);
    float d1 = length(rp - vec2(0.13, 0.08));
    float d2 = length(rp - vec2(-0.12, 0.06));
    float d3 = length(rp - vec2(0.02, -0.12));

    float c0 = 1.0 - smoothstep(0.04, 0.48, d0);
    float c1 = 1.0 - smoothstep(0.02, 0.35, d1);
    float c2 = 1.0 - smoothstep(0.02, 0.35, d2);
    float c3 = 1.0 - smoothstep(0.02, 0.34, d3);
    float puff = clamp(c0 * 0.62 + max(max(c1, c2), c3) * 0.48, 0.0, 1.0);
    // Soft radial feather so overlapping puffs blend into a silky continuous plume
    puff *= puff * (1.0 - smoothstep(0.32, 0.50, d0));
    if (puff <= 0.008) discard;

    // Subtle top-lit volumetric shading across the smoke puff
    float shade = 0.82 + 0.22 * clamp(-p.y + 0.5, 0.0, 1.0);

    vec3 smokeRgb;
    if (uColorMode < 0.5) {
      // Authentic TF2 warm-grey billowing rocket smoke
      smokeRgb = mix(vec3(0.80, 0.78, 0.75), vec3(0.46, 0.47, 0.51), vAge) * shade;
    } else if (uColorMode < 1.5) {
      // Runner slot color (convert linear THREE.Color -> vibrant sRGB)
      vec3 rc = pow(max(uRunnerColor, vec3(0.0)), vec3(1.0 / 2.2));
      smokeRgb = mix(min(vec3(1.0), rc * 1.15 + vec3(0.12)), rc * 0.78, vAge) * shade;
    } else if (uColorMode < 2.5) {
      // JumpHUD custom hex color
      vec3 cc = pow(max(uCustomColor, vec3(0.0)), vec3(1.0 / 2.2));
      smokeRgb = mix(min(vec3(1.0), cc * 1.15 + vec3(0.10)), cc * 0.80, vAge) * shade;
    } else {
      // JumpHUD Rainbow smoke trail (vivid full-spectrum cycling along every shot!)
      float hue = fract(vAge * 2.45 - uTime * 0.55 + vSeed * 0.05);
      smokeRgb = hsv2rgb(vec3(hue, 0.90, 1.0)) * shade;
    }

    // Hot fiery orange-gold exhaust ember right behind the rocket nozzle (age < 0.11)
    float emberLife = mix(0.11, 0.012, uPlume * uRocketView);
    float fireMask = 1.0 - smoothstep(0.0, emberLife, vAge);
    float coreHot = (1.0 - smoothstep(0.0, 0.28, d0)) * fireMask;
    vec3 fireCol = mix(vec3(1.0, 0.48, 0.08), vec3(1.0, 0.94, 0.62), coreHot);
    vec3 finalRgb = mix(smokeRgb, fireCol, fireMask * (uColorMode < 0.5 ? 0.90 : 0.48));

    float alpha = clamp(puff * baseA * (1.0 + fireMask * 0.45), 0.0, 0.86);
    gl_FragColor = vec4(finalRgb, alpha);
  }
`;

function hash01(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

/**
 * Deterministic, zero-allocation TF2 Rocket Smoke Trail renderer with JumpHUD color/rainbow modes.
 * Evaluates smoke puffs directly from `RunTrack.projectiles` at any `demoTick` — 100% exact under
 * scrubbing, reverse playback, slow-mo, pause, A-B looping, and `.webm` clip recording.
 */
export class RocketSmokeRenderer {
  readonly points: THREE.Points;
  private geometry: THREE.BufferGeometry;
  private material: THREE.ShaderMaterial;

  private posArr = new Float32Array(MAX_PUFFS * 3);
  private sizeArr = new Float32Array(MAX_PUFFS);
  private alphaArr = new Float32Array(MAX_PUFFS);
  private ageArr = new Float32Array(MAX_PUFFS);
  private seedArr = new Float32Array(MAX_PUFFS);

  private posAttr: THREE.BufferAttribute;
  private sizeAttr: THREE.BufferAttribute;
  private alphaAttr: THREE.BufferAttribute;
  private ageAttr: THREE.BufferAttribute;
  private seedAttr: THREE.BufferAttribute;

  private lastCustomHex = '';
  private isXRay = false;
  private baseOpacity = 0.78;
  private opacityScale = 1.0;

  constructor(runnerColorHex: number) {
    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.posArr, 3);
    this.sizeAttr = new THREE.BufferAttribute(this.sizeArr, 1);
    this.alphaAttr = new THREE.BufferAttribute(this.alphaArr, 1);
    this.ageAttr = new THREE.BufferAttribute(this.ageArr, 1);
    this.seedAttr = new THREE.BufferAttribute(this.seedArr, 1);

    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr.setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.ageAttr.setUsage(THREE.DynamicDrawUsage);
    this.seedAttr.setUsage(THREE.DynamicDrawUsage);

    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('aSize', this.sizeAttr);
    this.geometry.setAttribute('aAlpha', this.alphaAttr);
    this.geometry.setAttribute('aAge', this.ageAttr);
    this.geometry.setAttribute('aSeed', this.seedAttr);
    this.geometry.setDrawRange(0, 0);

    this.material = new THREE.ShaderMaterial({
      vertexShader: TF2_SMOKE_VERT,
      fragmentShader: TF2_SMOKE_FRAG,
      uniforms: {
        uPlume: { value: 1 }, uRocketView: { value: 0 },
        uProjScale: { value: 520.0 },
        uColorMode: { value: 0.0 },
        uRunnerColor: { value: new THREE.Color(runnerColorHex) },
        uCustomColor: { value: new THREE.Color(0x38bdf8) },
        uOpacity: { value: 0.78 },
        uTime: { value: 0.0 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
  }

  setRunnerColor(colorHex: number): void {
    this.material.uniforms.uRunnerColor.value.setHex(colorHex);
  }

  setProjectionScale(viewportHeightPx: number, vFovDeg: number, plume = false, rocketView = false): void {
    this.material.uniforms.uPlume.value = Number(plume);
    this.material.uniforms.uRocketView.value = Number(rocketView);
    const halfFovRad = ((vFovDeg * Math.PI) / 180) * 0.5;
    const tanHalf = Math.max(0.15, Math.tan(halfFovRad));
    this.material.uniforms.uProjScale.value = (viewportHeightPx * 0.5) / tanHalf;
  }

  setOpacityMultiplier(mult: number): void {
    this.opacityScale = Math.max(0, Math.min(1, mult));
    this.material.uniforms.uOpacity.value = this.baseOpacity * this.opacityScale;
  }

  update(
    track: RunTrack | null,
    demoTick: number | null,
    tickRate: number,
    cfg: RocketSmokeConfig,
    elapsedSec: number,
  ): void {
    if (!cfg.enabled || !track || demoTick === null) {
      this.points.visible = false;
      this.geometry.setDrawRange(0, 0);
      return;
    }

    const modeNum =
      cfg.colorMode === 'tf2'
        ? 0.0
        : cfg.colorMode === 'runner'
          ? 1.0
          : cfg.colorMode === 'custom'
            ? 2.0
            : 3.0;
    this.material.uniforms.uColorMode.value = modeNum;
    this.baseOpacity = Math.max(0.1, Math.min(1.0, cfg.opacity));
    this.material.uniforms.uOpacity.value = this.baseOpacity * this.opacityScale;
    this.material.uniforms.uTime.value = elapsedSec;

    if (cfg.customColorHex !== this.lastCustomHex) {
      this.lastCustomHex = cfg.customColorHex;
      const clean = cfg.customColorHex.trim().replace(/^#/, '');
      if (/^[0-9a-fA-F]{6}$/.test(clean)) {
        this.material.uniforms.uCustomColor.value.setHex(parseInt(clean, 16));
      }
    }

    if (this.isXRay !== cfg.xray) {
      this.isXRay = cfg.xray;
      this.material.depthTest = !cfg.xray;
      this.material.needsUpdate = true;
      this.points.renderOrder = cfg.xray ? 14 : 6;
    }

    const smokeLifeSec = 0.68;
    const smokeLifeTicks = smokeLifeSec * tickRate;
    const puffStepTicks = 0.28; // ~238 puffs/sec (~4.6u spacing @ 1100 u/s) -> dense continuous TF2 plume
    const scaleMult = Math.max(0.4, Math.min(2.5, cfg.scale));

    const projs = track.projectiles;
    const pTicks = track.projSampleTicks;
    const pX = track.projSampleX;
    const pY = track.projSampleY;
    const pZ = track.projSampleZ;

    let count = 0;

    for (let i = 0; i < projs.length && count < MAX_PUFFS; i++) {
      const proj = projs[i];
      if (proj.kind !== PROJ_KIND_ROCKET || proj.sampleCount === 0) continue;
      if (proj.spawnTick > demoTick) continue;
      if (proj.endTick + smokeLifeTicks < demoTick) continue;

      const sStart = proj.sampleOffset;
      const sEnd = sStart + proj.sampleCount - 1;
      const firstT = pTicks[sStart];
      const lastT = proj.hasDetonation ? Math.max(pTicks[sEnd], proj.endTick) : pTicks[sEnd];

      const emitEnd = Math.min(demoTick, lastT);
      const emitStart = Math.max(firstT, demoTick - smokeLifeTicks);
      if (emitEnd < emitStart) continue;

      // Estimate normalized flight direction (Source space) for subtle rear nozzle offset
      const endSrcX = proj.hasDetonation ? proj.detX : pX[sEnd];
      const endSrcY = proj.hasDetonation ? proj.detY : pY[sEnd];
      const endSrcZ = proj.hasDetonation ? proj.detZ : pZ[sEnd];
      let dirX = endSrcX - pX[sStart];
      let dirY = endSrcY - pY[sStart];
      let dirZ = endSrcZ - pZ[sStart];
      const dirLen = Math.hypot(dirX, dirY, dirZ);
      if (dirLen > 1e-2) {
        dirX /= dirLen;
        dirY /= dirLen;
        dirZ /= dirLen;
      } else {
        dirX = 0;
        dirY = 0;
        dirZ = 0;
      }

      // Snap puff timestamps to a deterministic grid anchored at `firstT` so puffs stay stationary in world space!
      const kMin = Math.max(0, Math.floor((emitStart - firstT) / puffStepTicks));
      const kMax = Math.floor((emitEnd - firstT) / puffStepTicks);

      // Walk sample cursor forward monotonically along this rocket's samples
      let seg = sStart;

      for (let k = kMin; k <= kMax && count < MAX_PUFFS; k++) {
        const puffTick = firstT + k * puffStepTicks;
        const ageTicks = demoTick - puffTick;
        if (ageTicks < 0 || ageTicks > smokeLifeTicks) continue;

        const ageNorm = ageTicks / smokeLifeTicks;
        const ageSec = ageTicks / tickRate;

        // Interpolate rocket position at `puffTick`
        while (seg < sEnd - 1 && pTicks[seg + 1] < puffTick) seg++;

        let sx: number, sy: number, sz: number;
        if (puffTick <= pTicks[sStart]) {
          sx = pX[sStart];
          sy = pY[sStart];
          sz = pZ[sStart];
        } else if (puffTick >= pTicks[sEnd]) {
          if (proj.hasDetonation && lastT > pTicks[sEnd]) {
            const f = Math.max(0, Math.min(1, (puffTick - pTicks[sEnd]) / (lastT - pTicks[sEnd])));
            sx = pX[sEnd] + (proj.detX - pX[sEnd]) * f;
            sy = pY[sEnd] + (proj.detY - pY[sEnd]) * f;
            sz = pZ[sEnd] + (proj.detZ - pZ[sEnd]) * f;
          } else {
            sx = pX[sEnd];
            sy = pY[sEnd];
            sz = pZ[sEnd];
          }
        } else {
          const t0 = pTicks[seg];
          const t1 = pTicks[seg + 1];
          const f = t1 > t0 ? (puffTick - t0) / (t1 - t0) : 0;
          sx = pX[seg] + (pX[seg + 1] - pX[seg]) * f;
          sy = pY[seg] + (pY[seg + 1] - pY[seg]) * f;
          sz = pZ[seg] + (pZ[seg + 1] - pZ[seg]) * f;
        }

        // Offset directly to the rear nozzle of w_rocket.mdl (half-length ~18u)
        sx -= dirX * 18;
        sy -= dirY * 18;
        sz -= dirZ * 18;

        // Deterministic turbulent billow drift + gentle upward thermal rise
        const r0 = hash01(proj.entityId, k * 3 + 1);
        const r1 = hash01(proj.entityId, k * 3 + 2);
        const r2 = hash01(proj.entityId, k * 3 + 3);
        const spread = (2.2 + ageSec * 24.0) * scaleMult;
        const driftX = (r0 - 0.5) * spread;
        const driftY = (r1 - 0.5) * spread;
        const driftZ = (r2 - 0.5) * spread + ageSec * 16.0; // Source +Z thermal rise

        // Source (x, y, z) -> Three.js (x, z, -y)
        const p3 = count * 3;
        this.posArr[p3] = sx + driftX;
        this.posArr[p3 + 1] = sz + driftZ;
        this.posArr[p3 + 2] = -(sy + driftY);

        // Expand from dense 17u nozzle puff -> 55u soft dissipating cloud
        this.sizeArr[count] = (17.0 + ageNorm * 38.0 + r0 * 7.0) * scaleMult;
        // Quick fade-in, silky overlapping density, smooth exponential dissipation
        const fadeIn = Math.min(1.0, ageNorm / 0.04);
        const fadeOut = (1.0 - ageNorm) * (1.0 - ageNorm);
        this.alphaArr[count] = fadeIn * fadeOut * 0.48;
        this.ageArr[count] = ageNorm;
        this.seedArr[count] = r0;
        count++;
      }
    }

    if (count === 0) {
      this.points.visible = false;
      this.geometry.setDrawRange(0, 0);
      return;
    }

    this.points.visible = true;
    this.posAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
    this.ageAttr.needsUpdate = true;
    this.seedAttr.needsUpdate = true;
    this.geometry.setDrawRange(0, count);
  }

  get hasActivePuffs(): boolean {
    return this.geometry.drawRange.count > 0;
  }

  hide(): void {
    this.points.visible = false;
    this.geometry.setDrawRange(0, 0);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
