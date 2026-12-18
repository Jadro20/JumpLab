import * as THREE from 'three';

export interface PostProcessConfig {
  /** Toggleable selective bloom pass (makes rockets, trails, and Neon/Energy/Galaxy Chams pop). */
  bloomEnabled: boolean;
  /** Bloom additive strength multiplier (0.0 .. 2.5, default 0.45). */
  bloomIntensity: number;
  /** Luminance threshold for bright-pass extraction (0.3 .. 1.5, default 0.82). */
  bloomThreshold: number;
  /** Toggleable cinematic depth of field pass backed by WebGL2 DepthTexture. */
  dofEnabled: boolean;
  /** Focus distance in world units (50 .. 4000, default 320). */
  dofFocusDistance: number;
  /** Aperture / bokeh blur strength (0.0 .. 2.0, default 0.65). */
  dofAperture: number;
  /** Automatically track the active target runner distance for DoF focus. */
  dofAutoFocus: boolean;
}

export const DEFAULT_POST_PROCESS_CONFIG: PostProcessConfig = {
  bloomEnabled: false,
  bloomIntensity: 0.45,
  bloomThreshold: 0.82,
  dofEnabled: false,
  dofFocusDistance: 320,
  dofAperture: 0.65,
  dofAutoFocus: true,
};

export function isPostProcessActive(cfg: PostProcessConfig): boolean {
  return (cfg.bloomEnabled && cfg.bloomIntensity > 0.005) || (cfg.dofEnabled && cfg.dofAperture > 0.005);
}

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Soft-knee luminance bright-pass extraction with slight chroma boost so neon/rocket glows pop
// without washing out neutral lit TF2 geometry.
const BRIGHT_PASS_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uInput;
uniform float uThreshold;
uniform float uKnee;
varying vec2 vUv;

void main() {
  vec3 c = texture2D(uInput, vUv).rgb;
  // Use max channel blended with Rec.709 luminance so saturated Neon/Energy/Galaxy colors bloom cleanly
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float maxC = max(c.r, max(c.g, c.b));
  float brightness = mix(luma, maxC, 0.52);

  float soft = brightness - uThreshold + uKnee;
  soft = clamp(soft, 0.0, 2.0 * uKnee);
  soft = soft * soft / max(4.0 * uKnee, 0.0001);
  float contrib = max(soft, brightness - uThreshold) / max(brightness, 0.0001);
  contrib = clamp(contrib, 0.0, 2.0);

  vec3 extracted = c * contrib;
  // Softly compress extreme spikes so explosions don't white-out the whole frame
  extracted = extracted / (1.0 + extracted * 0.25);
  gl_FragColor = vec4(extracted, 1.0);
}
`;

// Separable 9-tap Gaussian blur
const BLUR_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uInput;
uniform vec2 uDirection;
varying vec2 vUv;

void main() {
  vec3 sum = texture2D(uInput, vUv).rgb * 0.2270270270;
  sum += texture2D(uInput, vUv + uDirection * 1.3846153846).rgb * 0.3162162162;
  sum += texture2D(uInput, vUv - uDirection * 1.3846153846).rgb * 0.3162162162;
  sum += texture2D(uInput, vUv + uDirection * 3.2307692308).rgb * 0.0702702703;
  sum += texture2D(uInput, vUv - uDirection * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(sum, 1.0);
}
`;

// Cinematic depth-aware Vogel-disk bokeh DoF pass + selective bloom composite
const COMPOSITE_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uColor;
uniform sampler2D uDepth;
uniform sampler2D uBloom1;
uniform sampler2D uBloom2;
uniform sampler2D uBloom3;
uniform vec2 uTexelSize;
uniform float uNear;
uniform float uFar;
uniform float uFocusDistance;
uniform float uAperture;
uniform float uDofEnabled;
uniform float uBloomEnabled;
uniform float uBloomIntensity;
varying vec2 vUv;

float linearizeDepth(float d) {
  float z = d * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / max(0.0001, uFar + uNear - z * (uFar - uNear));
}

float computeCoC(float dist) {
  float focus = max(12.0, uFocusDistance);
  // Relative depth offset so foreground & background blur naturally at any jump map scale
  float diff = abs(dist - focus);
  float deadZone = focus * 0.22;
  float range = max(60.0, focus * 0.95);
  float coc = smoothstep(deadZone, deadZone + range, diff);
  return clamp(coc * uAperture, 0.0, 1.5);
}

void main() {
  vec4 base = texture2D(uColor, vUv);
  vec3 color = base.rgb;

  if (uDofEnabled > 0.5 && uAperture > 0.005) {
    float centerDepth = linearizeDepth(texture2D(uDepth, vUv).r);
    float centerCoC = computeCoC(centerDepth);

    if (centerCoC > 0.015) {
      float maxRadiusPx = 9.0 * min(1.5, centerCoC);
      vec3 acc = color;
      float wSum = 1.0;

      // 12-tap golden-angle Vogel disk bokeh
      const float GOLDEN_ANGLE = 2.39996323;
      for (int i = 1; i <= 12; i++) {
        float fi = float(i);
        float r = sqrt(fi / 12.0) * maxRadiusPx;
        float theta = fi * GOLDEN_ANGLE;
        vec2 offset = vec2(cos(theta), sin(theta)) * r * uTexelSize;
        vec2 suv = clamp(vUv + offset, vec2(0.0), vec2(1.0));
        vec3 sCol = texture2D(uColor, suv).rgb;
        float sDepth = linearizeDepth(texture2D(uDepth, suv).r);
        float sCoC = computeCoC(sDepth);

        // Foreground rejection so a crisp focused runner does not get washed out by a blurred backdrop
        float w = (sDepth < centerDepth - 24.0) ? clamp(sCoC * 1.15, 0.12, 1.0) : clamp(max(centerCoC, sCoC), 0.2, 1.0);
        acc += sCol * w;
        wSum += w;
      }
      color = acc / wSum;
    }
  }

  if (uBloomEnabled > 0.5 && uBloomIntensity > 0.005) {
    vec3 b1 = texture2D(uBloom1, vUv).rgb;
    vec3 b2 = texture2D(uBloom2, vUv).rgb;
    vec3 b3 = texture2D(uBloom3, vUv).rgb;
    vec3 bloom = b1 * 0.42 + b2 * 0.36 + b3 * 0.22;
    // Filmic-gentle screen/add hybrid so bright areas glow vibrantly without clipping hard
    vec3 scaled = bloom * uBloomIntensity;
    color = color + scaled * (1.0 - color * 0.28);
  }

  gl_FragColor = vec4(color, base.a);
}
`;

// Simple fullscreen texture blit / accumulation shader for shutter-angle motion blur
const ACCUM_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uTexture;
uniform float uWeight;
uniform float uAdditive;
varying vec2 vUv;

void main() {
  vec4 c = texture2D(uTexture, vUv);
  if (uAdditive > 0.5) {
    gl_FragColor = vec4(c.rgb * uWeight, 1.0);
  } else {
    gl_FragColor = vec4(c.rgb, uWeight);
  }
}
`;

const BLIT_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uTexture;
varying vec2 vUv;

void main() {
  gl_FragColor = vec4(texture2D(uTexture, vUv).rgb, 1.0);
}
`;

const _prevClearColor = new THREE.Color();

/**
 * Render Engine 2.0 WebGL2 Post-Processing Pipeline.
 *
 * Provides:
 * - Selective Bloom (multi-scale separable Gaussian pyramid with soft-knee threshold)
 * - Cinematic Depth of Field (real WebGL2 DepthTexture + golden-angle bokeh + auto-focus)
 * - Multi-Subframe Shutter-Angle Motion Blur accumulator for offline Studio Renders
 *
 * Designed for **zero overhead when disabled**: no render targets are allocated or bound
 * until Bloom, DoF, or Motion Blur is actively turned on.
 */
export class PostProcessPipeline {
  private quadScene: THREE.Scene;
  private quadCamera: THREE.OrthographicCamera;
  private quadGeo: THREE.PlaneGeometry;
  private quadMesh: THREE.Mesh;

  private brightMat: THREE.ShaderMaterial;
  private blurMat: THREE.ShaderMaterial;
  private compositeMat: THREE.ShaderMaterial;
  private accumMat: THREE.ShaderMaterial;
  private blitMat: THREE.ShaderMaterial;

  // Color + depth targets (allocated lazily when bloom or DoF is enabled)
  private sceneRT: THREE.WebGLRenderTarget | null = null;
  private rtWidth = 0;
  private rtHeight = 0;
  private rtHasDepth = false;

  // 3-level bloom pyramid (half, quarter, eighth)
  private bloomRTs: (THREE.WebGLRenderTarget | null)[] = [null, null, null];
  private bloomPingRTs: (THREE.WebGLRenderTarget | null)[] = [null, null, null];

  // Offline shutter-angle motion blur accumulator targets
  private mbSubframeTex: THREE.FramebufferTexture | null = null;
  private mbAccumRT: THREE.WebGLRenderTarget | null = null;
  private mbWidth = 0;
  private mbHeight = 0;
  private mbIsFloat = false;

  constructor() {
    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);

    this.brightMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BRIGHT_PASS_FRAG,
      uniforms: {
        uInput: { value: null },
        uThreshold: { value: DEFAULT_POST_PROCESS_CONFIG.bloomThreshold },
        uKnee: { value: 0.25 },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLUR_FRAG,
      uniforms: {
        uInput: { value: null },
        uDirection: { value: new THREE.Vector2(1, 0) },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    this.compositeMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOSITE_FRAG,
      uniforms: {
        uColor: { value: null },
        uDepth: { value: null },
        uBloom1: { value: null },
        uBloom2: { value: null },
        uBloom3: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
        uNear: { value: 4 },
        uFar: { value: 28000 },
        uFocusDistance: { value: DEFAULT_POST_PROCESS_CONFIG.dofFocusDistance },
        uAperture: { value: DEFAULT_POST_PROCESS_CONFIG.dofAperture },
        uDofEnabled: { value: 0 },
        uBloomEnabled: { value: 0 },
        uBloomIntensity: { value: DEFAULT_POST_PROCESS_CONFIG.bloomIntensity },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    this.accumMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: ACCUM_FRAG,
      uniforms: {
        uTexture: { value: null },
        uWeight: { value: 1 },
        uAdditive: { value: 1 },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });

    this.blitMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLIT_FRAG,
      uniforms: {
        uTexture: { value: null },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    this.quadMesh = new THREE.Mesh(this.quadGeo, this.blitMat);
    this.quadMesh.frustumCulled = false;
    this.quadScene.add(this.quadMesh);
  }

  private ensureSceneTargets(
    renderer: THREE.WebGLRenderer,
    width: number,
    height: number,
    needDepth: boolean,
    needBloom: boolean,
  ): void {
    // Round up to even dimensions so Dual POV odd-width panes (halfW vs halfW+1) share one RT without reallocating per frame
    const w = Math.max(2, Math.ceil(Math.floor(width) / 2) * 2);
    const h = Math.max(2, Math.ceil(Math.floor(height) / 2) * 2);

    if (!this.sceneRT || this.rtWidth !== w || this.rtHeight !== h || (needDepth && !this.rtHasDepth)) {
      this.disposeSceneTargets();
      const gl = renderer.getContext();
      const isWebGL2 = renderer.capabilities.isWebGL2;
      const canHalfFloat = isWebGL2 && Boolean(gl.getExtension('EXT_color_buffer_float'));

      const depthTexture = needDepth && isWebGL2 ? new THREE.DepthTexture(w, h) : undefined;
      if (depthTexture) {
        depthTexture.format = THREE.DepthFormat;
        depthTexture.type = THREE.UnsignedIntType;
        depthTexture.minFilter = THREE.NearestFilter;
        depthTexture.magFilter = THREE.NearestFilter;
      }

      this.sceneRT = new THREE.WebGLRenderTarget(w, h, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        type: canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
        depthBuffer: true,
        stencilBuffer: false,
        depthTexture,
      });
      this.rtWidth = w;
      this.rtHeight = h;
      this.rtHasDepth = Boolean(depthTexture);
    }

    if (needBloom && !this.bloomRTs[0]) {
      const gl = renderer.getContext();
      const canHalfFloat =
        renderer.capabilities.isWebGL2 && Boolean(gl.getExtension('EXT_color_buffer_float'));
      const type = canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;
      for (let level = 0; level < 3; level++) {
        const bw = Math.max(2, w >> (level + 1));
        const bh = Math.max(2, h >> (level + 1));
        this.bloomRTs[level] = new THREE.WebGLRenderTarget(bw, bh, {
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          format: THREE.RGBAFormat,
          type,
          depthBuffer: false,
          stencilBuffer: false,
        });
        this.bloomPingRTs[level] = new THREE.WebGLRenderTarget(bw, bh, {
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          format: THREE.RGBAFormat,
          type,
          depthBuffer: false,
          stencilBuffer: false,
        });
      }
    }
  }

  /**
   * Renders `scene` with `camera` into a specific viewport/scissor rect with selective Bloom
   * and/or cinematic Depth of Field. Supports both full-frame Shared Race and Dual POV panes.
   */
  renderPass(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    rect: { x: number; y: number; w: number; h: number },
    cfg: PostProcessConfig,
    focusDistanceOverride?: number,
  ): void {
    const needBloom = cfg.bloomEnabled && cfg.bloomIntensity > 0.005;
    const needDof = cfg.dofEnabled && cfg.dofAperture > 0.005;
    if (!needBloom && !needDof) {
      renderer.setViewport(rect.x, rect.y, rect.w, rect.h);
      renderer.setScissor(rect.x, rect.y, rect.w, rect.h);
      renderer.render(scene, camera);
      return;
    }

    const pr = renderer.getPixelRatio();
    const targetW = Math.max(2, Math.floor(rect.w * pr));
    const targetH = Math.max(2, Math.floor(rect.h * pr));
    this.ensureSceneTargets(renderer, targetW, targetH, needDof, needBloom);

    const sceneRT = this.sceneRT!;
    const prevTarget = renderer.getRenderTarget();
    const prevScissorTest = renderer.getScissorTest();
    const prevAutoClear = renderer.autoClear;

    // 1. Render main scene into offscreen RT (full RT bounds, no scissor clipping)
    renderer.setScissorTest(false);
    renderer.setRenderTarget(sceneRT);
    renderer.autoClear = true;
    renderer.clear();
    renderer.render(scene, camera);

    // 2. Selective Bloom pyramid (extract bright-pass -> separable Gaussian blur x 3 octaves)
    if (needBloom) {
      const b0 = this.bloomRTs[0]!;
      const p0 = this.bloomPingRTs[0]!;
      this.brightMat.uniforms.uInput.value = sceneRT.texture;
      this.brightMat.uniforms.uThreshold.value = cfg.bloomThreshold;
      this.brightMat.uniforms.uKnee.value = Math.max(0.12, cfg.bloomThreshold * 0.28);
      this.drawFullscreen(renderer, this.brightMat, b0);

      // Horizontal + vertical Gaussian blur across 3 mip levels
      for (let level = 0; level < 3; level++) {
        const dst = this.bloomRTs[level]!;
        const ping = this.bloomPingRTs[level]!;
        if (level > 0) {
          // Downsample from previous level
          this.blitMat.uniforms.uTexture.value = this.bloomRTs[level - 1]!.texture;
          this.drawFullscreen(renderer, this.blitMat, dst);
        }
        const invW = 1 / dst.width;
        const invH = 1 / dst.height;
        const spread = level === 0 ? 1.0 : level === 1 ? 1.35 : 1.7;

        this.blurMat.uniforms.uInput.value = dst.texture;
        this.blurMat.uniforms.uDirection.value.set(invW * spread, 0);
        this.drawFullscreen(renderer, this.blurMat, ping);

        this.blurMat.uniforms.uInput.value = ping.texture;
        this.blurMat.uniforms.uDirection.value.set(0, invH * spread);
        this.drawFullscreen(renderer, this.blurMat, dst);
      }
    }

    // 3. Composite DoF + Bloom into the destination viewport/scissor rect
    const effFocus =
      focusDistanceOverride !== undefined && Number.isFinite(focusDistanceOverride)
        ? focusDistanceOverride
        : cfg.dofFocusDistance;

    this.compositeMat.uniforms.uColor.value = sceneRT.texture;
    this.compositeMat.uniforms.uDepth.value = sceneRT.depthTexture ?? null;
    this.compositeMat.uniforms.uBloom1.value = this.bloomRTs[0]?.texture ?? sceneRT.texture;
    this.compositeMat.uniforms.uBloom2.value = this.bloomRTs[1]?.texture ?? sceneRT.texture;
    this.compositeMat.uniforms.uBloom3.value = this.bloomRTs[2]?.texture ?? sceneRT.texture;
    this.compositeMat.uniforms.uTexelSize.value.set(1 / targetW, 1 / targetH);
    this.compositeMat.uniforms.uNear.value = camera.near;
    this.compositeMat.uniforms.uFar.value = camera.far;
    this.compositeMat.uniforms.uFocusDistance.value = Math.max(12, effFocus);
    this.compositeMat.uniforms.uAperture.value = cfg.dofAperture;
    this.compositeMat.uniforms.uDofEnabled.value = needDof && this.rtHasDepth ? 1 : 0;
    this.compositeMat.uniforms.uBloomEnabled.value = needBloom ? 1 : 0;
    this.compositeMat.uniforms.uBloomIntensity.value = cfg.bloomIntensity;

    renderer.setRenderTarget(prevTarget);
    renderer.setScissorTest(prevScissorTest);
    renderer.setViewport(rect.x, rect.y, rect.w, rect.h);
    renderer.setScissor(rect.x, rect.y, rect.w, rect.h);
    renderer.autoClear = false;
    this.quadMesh.material = this.compositeMat;
    renderer.render(this.quadScene, this.quadCamera);
    renderer.autoClear = prevAutoClear;
  }

  private drawFullscreen(
    renderer: THREE.WebGLRenderer,
    mat: THREE.ShaderMaterial,
    target: THREE.WebGLRenderTarget,
  ): void {
    this.quadMesh.material = mat;
    renderer.setRenderTarget(target);
    renderer.autoClear = true;
    renderer.clear();
    renderer.render(this.quadScene, this.quadCamera);
  }

  // --- Offline Multi-Subframe Shutter-Angle Motion Blur Accumulator ---

  private ensureMotionBlurTargets(renderer: THREE.WebGLRenderer, bufW: number, bufH: number): void {
    if (this.mbAccumRT && this.mbSubframeTex && this.mbWidth === bufW && this.mbHeight === bufH) {
      return;
    }
    this.disposeMotionBlurTargets();

    const gl = renderer.getContext();
    const isWebGL2 = renderer.capabilities.isWebGL2;
    const hasFloatBuf = isWebGL2 && Boolean(gl.getExtension('EXT_color_buffer_float'));
    const hasFloatLinear = isWebGL2 && Boolean(gl.getExtension('OES_texture_float_linear'));
    const hasHalfFloatBuf = isWebGL2 && Boolean(gl.getExtension('EXT_color_buffer_half_float'));

    this.mbIsFloat = hasFloatBuf || hasHalfFloatBuf;
    const texType = hasFloatBuf && hasFloatLinear
      ? THREE.FloatType
      : this.mbIsFloat
        ? THREE.HalfFloatType
        : THREE.UnsignedByteType;

    this.mbSubframeTex = new THREE.FramebufferTexture(bufW, bufH);
    this.mbSubframeTex.minFilter = THREE.NearestFilter;
    this.mbSubframeTex.magFilter = THREE.NearestFilter;
    this.mbSubframeTex.colorSpace = THREE.NoColorSpace;

    this.mbAccumRT = new THREE.WebGLRenderTarget(bufW, bufH, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: texType,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.mbWidth = bufW;
    this.mbHeight = bufH;
  }

  beginMotionBlurFrame(renderer: THREE.WebGLRenderer, bufW: number, bufH: number): void {
    this.ensureMotionBlurTargets(renderer, bufW, bufH);
    const prevTarget = renderer.getRenderTarget();
    const prevScissor = renderer.getScissorTest();
    renderer.getClearColor(_prevClearColor);
    const prevAlpha = renderer.getClearAlpha();

    renderer.setScissorTest(false);
    renderer.setRenderTarget(this.mbAccumRT!);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();

    renderer.setClearColor(_prevClearColor, prevAlpha);
    renderer.setRenderTarget(prevTarget);
    renderer.setScissorTest(prevScissor);
  }

  /**
   * Copies the just-rendered default framebuffer into the subframe texture and adds it into the
   * motion blur accumulation buffer. Works cleanly across Dual POV, POV+Ghost, Shared Race,
   * Bloom, DoF, and viewmodel overlays with zero CPU readback stalls.
   */
  accumulateMotionBlurSubframe(
    renderer: THREE.WebGLRenderer,
    sampleIndex: number,
    totalSamples: number,
  ): void {
    if (!this.mbSubframeTex || !this.mbAccumRT) return;
    const prevTarget = renderer.getRenderTarget();
    const prevScissor = renderer.getScissorTest();
    const prevAutoClear = renderer.autoClear;

    renderer.setRenderTarget(null);
    renderer.copyFramebufferToTexture(this.mbSubframeTex);

    // Float/HalfFloat uses exact equal-weight additive accumulation; 8-bit fallback uses running average
    if (this.mbIsFloat) {
      this.accumMat.uniforms.uAdditive.value = 1;
      this.accumMat.uniforms.uWeight.value = 1 / Math.max(1, totalSamples);
      this.accumMat.blendSrc = THREE.OneFactor;
      this.accumMat.blendDst = THREE.OneFactor;
    } else {
      this.accumMat.uniforms.uAdditive.value = 0;
      this.accumMat.uniforms.uWeight.value = 1 / Math.max(1, sampleIndex + 1);
      this.accumMat.blendSrc = THREE.SrcAlphaFactor;
      this.accumMat.blendDst = THREE.OneMinusSrcAlphaFactor;
    }

    this.accumMat.uniforms.uTexture.value = this.mbSubframeTex;
    this.quadMesh.material = this.accumMat;
    renderer.setScissorTest(false);
    renderer.setRenderTarget(this.mbAccumRT);
    renderer.autoClear = false;
    renderer.render(this.quadScene, this.quadCamera);

    renderer.autoClear = prevAutoClear;
    renderer.setRenderTarget(prevTarget);
    renderer.setScissorTest(prevScissor);
  }

  /** Blits the accumulated shutter-angle frame back to the default drawing buffer. */
  presentMotionBlurFrame(renderer: THREE.WebGLRenderer, fullW: number, fullH: number): void {
    if (!this.mbAccumRT) return;
    const prevScissor = renderer.getScissorTest();
    const prevAutoClear = renderer.autoClear;

    renderer.setRenderTarget(null);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, fullW, fullH);
    renderer.autoClear = false;
    this.blitMat.uniforms.uTexture.value = this.mbAccumRT.texture;
    this.quadMesh.material = this.blitMat;
    renderer.render(this.quadScene, this.quadCamera);

    renderer.autoClear = prevAutoClear;
    renderer.setScissorTest(prevScissor);
    renderer.getContext().flush();
  }

  disposeSceneTargets(): void {
    this.sceneRT?.depthTexture?.dispose();
    this.sceneRT?.dispose();
    this.sceneRT = null;
    this.rtWidth = 0;
    this.rtHeight = 0;
    this.rtHasDepth = false;
    for (let i = 0; i < 3; i++) {
      this.bloomRTs[i]?.dispose();
      this.bloomRTs[i] = null;
      this.bloomPingRTs[i]?.dispose();
      this.bloomPingRTs[i] = null;
    }
  }

  disposeMotionBlurTargets(): void {
    this.mbSubframeTex?.dispose();
    this.mbSubframeTex = null;
    this.mbAccumRT?.dispose();
    this.mbAccumRT = null;
    this.mbWidth = 0;
    this.mbHeight = 0;
  }

  dispose(): void {
    this.disposeSceneTargets();
    this.disposeMotionBlurTargets();
    this.quadGeo.dispose();
    this.brightMat.dispose();
    this.blurMat.dispose();
    this.compositeMat.dispose();
    this.accumMat.dispose();
    this.blitMat.dispose();
  }
}
