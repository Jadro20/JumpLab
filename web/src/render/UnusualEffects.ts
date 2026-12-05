import * as THREE from 'three';

type UnusualStyle = 'flame' | 'beam' | 'orbit' | 'energy' | 'storm' | 'confetti';

interface UnusualSpec {
  name: string;
  style: UnusualStyle;
  primary: number;
  secondary: number;
  size: number;
  speed: number;
  heightOffset?: number;
}

const UNUSUAL_SPECS: Record<number, UnusualSpec> = {
  // Gen 1 Classics
  6: { name: 'Green Confetti', style: 'confetti', primary: 0x4ade80, secondary: 0xa7f3d0, size: 7.5, speed: 1.0 },
  7: { name: 'Purple Confetti', style: 'confetti', primary: 0xc084fc, secondary: 0xf0abfc, size: 7.5, speed: 1.0 },
  8: { name: 'Haunted Ghosts', style: 'orbit', primary: 0xd9f99d, secondary: 0x4ade80, size: 12.0, speed: 1.3 },
  9: { name: 'Green Energy', style: 'energy', primary: 0x4ade80, secondary: 0xd9f99d, size: 13.0, speed: 1.2 },
  10: { name: 'Purple Energy', style: 'energy', primary: 0xa855f7, secondary: 0xf0abfc, size: 13.0, speed: 1.2 },
  11: { name: 'Circling TF Logo', style: 'orbit', primary: 0xf59e0b, secondary: 0xfef08a, size: 11.5, speed: 1.6 },
  12: { name: 'Massed Flies', style: 'orbit', primary: 0xa3e635, secondary: 0x3f6212, size: 6.5, speed: 2.2 },
  13: { name: 'Burning Flames', style: 'flame', primary: 0xff6b00, secondary: 0xffd54f, size: 13.5, speed: 1.5 },
  14: { name: 'Scorching Flames', style: 'flame', primary: 0x22c55e, secondary: 0xbef264, size: 13.5, speed: 1.5 },
  15: { name: 'Searing Plasma', style: 'energy', primary: 0xfacc15, secondary: 0x4ade80, size: 12.5, speed: 1.3 },
  16: { name: 'Vivid Plasma', style: 'energy', primary: 0xfef08a, secondary: 0xfb923c, size: 12.5, speed: 1.3 },
  17: { name: 'Sunbeams', style: 'beam', primary: 0xfef08a, secondary: 0xffffff, size: 15.0, speed: 0.9 },
  18: { name: 'Circling Peace Sign', style: 'orbit', primary: 0x38bdf8, secondary: 0xe0f2fe, size: 11.5, speed: 1.5 },
  19: { name: 'Circling Heart', style: 'orbit', primary: 0xf472b6, secondary: 0xfbcfe8, size: 11.5, speed: 1.5 },

  // Gen 2
  29: { name: 'Stormy Storm', style: 'storm', primary: 0x64748b, secondary: 0x93c5fd, size: 12.5, speed: 1.2, heightOffset: 16 },
  30: { name: 'Blizzardy Storm', style: 'storm', primary: 0xe2e8f0, secondary: 0x93c5fd, size: 12.0, speed: 1.0, heightOffset: 16 },
  31: { name: "Nuts n' Bolts", style: 'orbit', primary: 0xd4d4d8, secondary: 0x71717a, size: 8.5, speed: 1.6 },
  32: { name: 'Orbiting Planets', style: 'orbit', primary: 0x60a5fa, secondary: 0xf59e0b, size: 10.5, speed: 1.2 },
  33: { name: 'Orbiting Fire', style: 'orbit', primary: 0xff6b00, secondary: 0xfef08a, size: 11.5, speed: 1.8 },
  34: { name: 'Bubbling', style: 'confetti', primary: 0x7dd3fc, secondary: 0xe0f2fe, size: 8.5, speed: 0.9 },
  35: { name: 'Smoking', style: 'storm', primary: 0x94a3b8, secondary: 0x475569, size: 13.0, speed: 0.8, heightOffset: 10 },
  36: { name: 'Steaming', style: 'storm', primary: 0xf1f5f9, secondary: 0xcbd5e1, size: 13.0, speed: 0.9, heightOffset: 10 },
  37: { name: 'Flaming Lantern', style: 'orbit', primary: 0xf97316, secondary: 0xfef08a, size: 12.0, speed: 1.6 },
  38: { name: 'Cloudy Moon', style: 'storm', primary: 0x818cf8, secondary: 0xe0e7ff, size: 14.0, speed: 0.9, heightOffset: 16 },
  39: { name: 'Cauldron Bubbles', style: 'confetti', primary: 0x4ade80, secondary: 0xa3e635, size: 9.0, speed: 1.1 },
  40: { name: 'Eerie Orbiting Fire', style: 'orbit', primary: 0x4ade80, secondary: 0xd9f99d, size: 11.5, speed: 1.8 },

  // Halloween / Gen 3 / Robo / Space
  43: { name: 'Knifestorm', style: 'storm', primary: 0x94a3b8, secondary: 0xef4444, size: 12.5, speed: 1.5, heightOffset: 16 },
  44: { name: 'Misty Skull', style: 'orbit', primary: 0x5eead4, secondary: 0x99f6e4, size: 13.0, speed: 1.2 },
  45: { name: 'Harvest Moon', style: 'storm', primary: 0x4ade80, secondary: 0xfef08a, size: 14.0, speed: 0.9, heightOffset: 16 },
  46: { name: "It's A Secret To Everybody", style: 'energy', primary: 0x8b5cf6, secondary: 0xc4b5fd, size: 13.5, speed: 1.3 },
  47: { name: 'Stormy 13th Hour', style: 'storm', primary: 0x7c3aed, secondary: 0xf472b6, size: 13.5, speed: 1.3, heightOffset: 16 },
  56: { name: 'Kill-a-Watt', style: 'energy', primary: 0xfacc15, secondary: 0x38bdf8, size: 11.5, speed: 2.0 },
  57: { name: 'Terror-Watt', style: 'energy', primary: 0x22c55e, secondary: 0xfef08a, size: 11.5, speed: 2.0 },
  58: { name: 'Cloud 9', style: 'orbit', primary: 0xf472b6, secondary: 0xfce7f3, size: 10.5, speed: 1.3 },
  59: { name: 'Aces High', style: 'orbit', primary: 0xfef2f2, secondary: 0xef4444, size: 9.5, speed: 1.5 },
  60: { name: 'Dead Presidents', style: 'orbit', primary: 0x4ade80, secondary: 0xbbf7d0, size: 9.5, speed: 1.4 },
  61: { name: 'Miami Nights', style: 'energy', primary: 0xf472b6, secondary: 0x38bdf8, size: 12.0, speed: 1.4 },
  62: { name: 'Disco Beat Down', style: 'beam', primary: 0xe879f9, secondary: 0x38bdf8, size: 13.5, speed: 1.3 },
  63: { name: 'Phosphorous', style: 'flame', primary: 0x84cc16, secondary: 0xd9f99d, size: 13.0, speed: 1.4 },
  64: { name: 'Sulphurous', style: 'flame', primary: 0xfacc15, secondary: 0xf97316, size: 13.0, speed: 1.4 },
  65: { name: 'Memory Leak', style: 'confetti', primary: 0x22c55e, secondary: 0x86efac, size: 9.0, speed: 1.5 },
  66: { name: 'Overclocked', style: 'confetti', primary: 0xfacc15, secondary: 0xfef08a, size: 9.0, speed: 1.5 },
  67: { name: 'Electrostatic', style: 'energy', primary: 0x38bdf8, secondary: 0xbae6fd, size: 12.0, speed: 1.8 },
  68: { name: 'Power Surge', style: 'energy', primary: 0xe879f9, secondary: 0xf5d0fe, size: 12.0, speed: 1.8 },
  69: { name: 'Anti-Freeze', style: 'energy', primary: 0x34d399, secondary: 0xa7f3d0, size: 13.0, speed: 1.2 },
  70: { name: 'Time Warp', style: 'energy', primary: 0x60a5fa, secondary: 0xc084fc, size: 13.0, speed: 1.2 },
  71: { name: 'Green Black Hole', style: 'energy', primary: 0x22c55e, secondary: 0x052e16, size: 13.5, speed: 1.4 },
  72: { name: 'Roboactive', style: 'energy', primary: 0xa3e635, secondary: 0x38bdf8, size: 13.0, speed: 1.5 },
  73: { name: 'Arcana', style: 'flame', primary: 0x2dd4bf, secondary: 0xfef08a, size: 14.0, speed: 1.4 },
  74: { name: 'Spellbound', style: 'flame', primary: 0xa855f7, secondary: 0xf0abfc, size: 14.0, speed: 1.4 },
  75: { name: 'Chiroptera Venenata', style: 'orbit', primary: 0x4ade80, secondary: 0x14532d, size: 11.5, speed: 1.7 },
  76: { name: 'Poisoned Shadows', style: 'energy', primary: 0x4ade80, secondary: 0x7c3aed, size: 13.5, speed: 1.3 },
  77: { name: 'Something Burning This Way Comes', style: 'flame', primary: 0xef4444, secondary: 0xfb923c, size: 14.0, speed: 1.5 },
  78: { name: 'Hellfire', style: 'flame', primary: 0xff4500, secondary: 0xffd54f, size: 14.5, speed: 1.6 },
  79: { name: 'Darkblaze', style: 'flame', primary: 0x9333ea, secondary: 0xf97316, size: 14.5, speed: 1.6 },
  80: { name: 'Demonflame', style: 'flame', primary: 0x10b981, secondary: 0xfef08a, size: 14.5, speed: 1.6 },
  81: { name: 'Bonzo The All-Gnawing', style: 'orbit', primary: 0xf43f5e, secondary: 0xc084fc, size: 12.5, speed: 1.5 },
  82: { name: 'Amaranthine', style: 'energy', primary: 0xd946ef, secondary: 0xfbcfe8, size: 13.0, speed: 1.3 },
  83: { name: 'Stare From Beyond', style: 'energy', primary: 0xf59e0b, secondary: 0xfef08a, size: 13.0, speed: 1.2 },
  84: { name: 'The Ooze', style: 'flame', primary: 0x84cc16, secondary: 0x22c55e, size: 13.0, speed: 1.3 },
  87: { name: 'Frostbite', style: 'energy', primary: 0x7dd3fc, secondary: 0xf0f9ff, size: 13.0, speed: 1.1 },
  88: { name: 'Molten Mallard', style: 'flame', primary: 0xf97316, secondary: 0xfde047, size: 13.0, speed: 1.5 },
  89: { name: 'Morning Glory', style: 'beam', primary: 0xfbbf24, secondary: 0x60a5fa, size: 14.5, speed: 1.0 },
  90: { name: 'Death at Dusk', style: 'beam', primary: 0x818cf8, secondary: 0xf472b6, size: 14.5, speed: 1.0 },
  91: { name: 'Abduction', style: 'beam', primary: 0x4ade80, secondary: 0x38bdf8, size: 13.5, speed: 1.3 },
  92: { name: 'Atomic', style: 'orbit', primary: 0x38bdf8, secondary: 0x4ade80, size: 11.0, speed: 1.9 },
  93: { name: 'Subatomic', style: 'orbit', primary: 0xf472b6, secondary: 0x818cf8, size: 11.0, speed: 1.9 },
  99: { name: 'Nebula', style: 'energy', primary: 0x38bdf8, secondary: 0xe879f9, size: 14.5, speed: 1.2 },
  100: { name: 'Death by Disco', style: 'beam', primary: 0xa855f7, secondary: 0x22d3ee, size: 13.0, speed: 1.4 },
  103: { name: 'Ether Trail', style: 'orbit', primary: 0x38bdf8, secondary: 0xe0f2fe, size: 11.0, speed: 1.7 },
  104: { name: 'Nether Trail', style: 'orbit', primary: 0xf43f5e, secondary: 0xfb923c, size: 11.0, speed: 1.7 },
  105: { name: 'Ancient Eldritch', style: 'energy', primary: 0x34d399, secondary: 0x818cf8, size: 13.5, speed: 1.3 },
  106: { name: 'Eldritch Flame', style: 'flame', primary: 0x2dd4bf, secondary: 0xa855f7, size: 14.0, speed: 1.5 },
  107: { name: 'Neutron Star', style: 'energy', primary: 0x60a5fa, secondary: 0xfef08a, size: 14.0, speed: 1.5 },
  108: { name: 'Tesla Coil', style: 'energy', primary: 0x38bdf8, secondary: 0xc084fc, size: 12.5, speed: 2.0 },
  109: { name: 'Starstorm Insomnia', style: 'confetti', primary: 0x818cf8, secondary: 0xf472b6, size: 10.0, speed: 1.3 },
  110: { name: 'Starstorm Slumber', style: 'confetti', primary: 0x38bdf8, secondary: 0xfef08a, size: 10.0, speed: 1.3 },
};

function getUnusualSpec(effectId: number): UnusualSpec {
  const known = UNUSUAL_SPECS[effectId];
  if (known) return known;
  // Deterministic vibrant spectral aura for any newer TF2 unusual effect ID
  const styles: UnusualStyle[] = ['energy', 'flame', 'orbit', 'beam', 'confetti'];
  const hueA = ((effectId * 137.508) % 360) / 360;
  const hueB = (hueA + 0.14) % 1;
  const cA = new THREE.Color().setHSL(hueA, 0.88, 0.58);
  const cB = new THREE.Color().setHSL(hueB, 0.92, 0.72);
  return {
    name: `Unusual #${effectId}`,
    style: styles[effectId % styles.length],
    primary: cA.getHex(),
    secondary: cB.getHex(),
    size: 12.0,
    speed: 1.35,
  };
}

let sharedSpriteTex: THREE.CanvasTexture | null = null;
function getUnusualSpriteTexture(): THREE.CanvasTexture {
  if (sharedSpriteTex) return sharedSpriteTex;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  grad.addColorStop(0.32, 'rgba(255,255,255,0.82)');
  grad.addColorStop(0.68, 'rgba(255,255,255,0.22)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  sharedSpriteTex = new THREE.CanvasTexture(canvas);
  sharedSpriteTex.needsUpdate = true;
  return sharedSpriteTex;
}

const PARTICLE_COUNT = 28;

/**
 * Lightweight, 240 FPS procedural TF2 Unusual Particle Aura rendered in Three.js.
 * Positioned in local space relative to the player's `bip_head` bone.
 */
export class UnusualEffectAura {
  readonly object: THREE.Points;
  private readonly spec: UnusualSpec;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.PointsMaterial;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly seeds: Float32Array;
  private readonly colA: THREE.Color;
  private readonly colB: THREE.Color;
  private readonly fadeRange = { value: new THREE.Vector2(12, 35) };

  constructor(effectId: number) {
    this.spec = getUnusualSpec(effectId);
    this.colA = new THREE.Color(this.spec.primary);
    this.colB = new THREE.Color(this.spec.secondary);

    this.positions = new Float32Array(PARTICLE_COUNT * 3);
    this.colors = new Float32Array(PARTICLE_COUNT * 3);
    this.seeds = new Float32Array(PARTICLE_COUNT * 4);

    // Deterministic per-particle phase/angle/radius seeds
    let s = (effectId * 2654435761) >>> 0;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.seeds[i * 4 + 0] = rand(); // phase
      this.seeds[i * 4 + 1] = rand() * Math.PI * 2; // base angle
      this.seeds[i * 4 + 2] = 0.45 + rand() * 0.75; // radius scale
      this.seeds[i * 4 + 3] = rand(); // color mix
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));

    this.material = new THREE.PointsMaterial({
      size: this.spec.size * 0.70,
      map: getUnusualSpriteTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      alphaTest: 0.025,
      blending: THREE.NormalBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });

    this.material.onBeforeCompile = shader => {
      shader.uniforms.uAuraFade = this.fadeRange;
      shader.vertexShader = 'uniform vec2 uAuraFade; varying float vAuraFade;\n' + shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n vAuraFade = smoothstep(uAuraFade.x, uAuraFade.y, length(mvPosition.xyz));',
      );
      shader.fragmentShader = 'varying float vAuraFade;\n' + shader.fragmentShader.replace(
        '#include <alphatest_fragment>', 'diffuseColor.a *= vAuraFade;\n#include <alphatest_fragment>',
      );
    };
    this.object = new THREE.Points(this.geometry, this.material);
    this.object.frustumCulled = false;
    this.object.renderOrder = 6;
    this.update(0, 1.0);
  }

  setNearFade(near: number, far: number): void {
    this.fadeRange.value.set(near, far);
  }

  update(timeSec: number, opacityScale: number): void {
    this.material.opacity = Math.max(0, Math.min(1, opacityScale)) * 0.8;
    const t = timeSec * this.spec.speed;
    const hOff = this.spec.heightOffset ?? 7.5;
    const style = this.spec.style;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const ph = this.seeds[i * 4 + 0];
      const ang0 = this.seeds[i * 4 + 1];
      const rad = this.seeds[i * 4 + 2];
      const mix0 = this.seeds[i * 4 + 3];

      let x = 0;
      let y = hOff;
      let z = 0;
      let brightness = 1.0;

      if (style === 'flame') {
        const life = (t * 0.95 + ph) % 1.0;
        const swirl = ang0 + life * 3.4;
        const r = (1.0 - life * 0.65) * 8.5 * rad;
        x = Math.cos(swirl) * r;
        z = Math.sin(swirl) * r;
        y = hOff - 2.0 + life * 20.0;
        brightness = Math.sin(life * Math.PI);
      } else if (style === 'beam') {
        const life = (t * 0.65 + ph) % 1.0;
        const rayAngle = ang0 + Math.sin(t * 0.6 + ph * 6.0) * 0.12;
        const spread = (1.0 - life) * 5.0 * rad + life * 11.0 * rad;
        x = Math.cos(rayAngle) * spread;
        z = Math.sin(rayAngle) * spread;
        y = hOff + 18.0 - life * 22.0;
        brightness = Math.sin(life * Math.PI) * 1.1;
      } else if (style === 'orbit') {
        const orbitAng = ang0 + t * 2.2;
        const r = 13.5 * rad;
        x = Math.cos(orbitAng) * r;
        z = Math.sin(orbitAng) * r;
        y = hOff + Math.sin(orbitAng * 2.0 + ph * 6.28) * 3.5;
        brightness = 0.72 + 0.28 * Math.sin(t * 4.0 + ph * 6.28);
      } else if (style === 'storm') {
        const life = (t * 0.8 + ph) % 1.0;
        if (i < 16) {
          // Cloud crown hovering above head
          const cAng = ang0 + t * 0.6;
          x = Math.cos(cAng) * 11.0 * rad;
          z = Math.sin(cAng) * 11.0 * rad;
          y = hOff + Math.sin(t * 1.6 + ph * 6.28) * 2.2;
          brightness = 0.7;
        } else {
          // Falling rain / snow / lightning sparks below cloud
          x = Math.cos(ang0) * 8.5 * rad;
          z = Math.sin(ang0) * 8.5 * rad;
          y = hOff - life * 16.0;
          brightness = Math.sin(life * Math.PI);
        }
      } else if (style === 'confetti') {
        const life = (t * 0.75 + ph) % 1.0;
        const drift = ang0 + Math.sin(t * 2.4 + ph * 6.28) * 0.5;
        const r = 11.5 * rad;
        x = Math.cos(drift) * r;
        z = Math.sin(drift) * r;
        y = hOff + 11.0 - life * 18.0;
        brightness = Math.sin(life * Math.PI);
      } else {
        // 'energy' — swirling luminous plasma core + orbiting sparks
        const swirl = ang0 + t * (1.5 + 0.7 * rad);
        const pulse = 0.78 + 0.22 * Math.sin(t * 3.2 + ph * 6.28);
        const r = 10.5 * rad * pulse;
        x = Math.cos(swirl) * r;
        z = Math.sin(swirl) * r;
        y = hOff + Math.sin(swirl * 1.5 + ph * 6.28) * 6.5;
        brightness = 0.65 + 0.35 * Math.sin(t * 5.0 + ph * 6.28);
      }

      const i3 = i * 3;
      this.positions[i3] = x;
      this.positions[i3 + 1] = y;
      this.positions[i3 + 2] = z;

      const mix = mix0 * 0.75 + (style === 'flame' ? ((t * 0.95 + ph) % 1.0) * 0.45 : 0);
      const m = Math.max(0, Math.min(1, mix));
      this.colors[i3] = (this.colA.r * (1 - m) + this.colB.r * m) * brightness;
      this.colors[i3 + 1] = (this.colA.g * (1 - m) + this.colB.g * m) * brightness;
      this.colors[i3 + 2] = (this.colA.b * (1 - m) + this.colB.b * m) * brightness;
    }

    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
