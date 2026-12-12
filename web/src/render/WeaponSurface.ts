import * as THREE from 'three';
import { beginRenderAsset } from '../engine/ExportReadiness';

export const finishes = {
  stock: 'Stock TF2', australium: 'Australium', jungle: 'TF2 jungle camo pattern', desert: 'TF2 desert camo pattern',
  brass: 'Brushed brass', arctic: 'Arctic camo', tiger: 'Tiger stripe',
};
export const sheens = {
  off: 'Off', team: 'Team Shine', deadly: 'Deadly Daffodil', manndarin: 'Manndarin',
  mean: 'Mean Green', agony: 'Agonizing Emerald', villain: 'Villainous Violet', hotrod: 'Hot Rod',
};
export const weaponEffects = { off: 'Off', hot: 'Hot', cool: 'Cool', isotope: 'Isotope' };
export interface WeaponAppearance {
  weaponSkinsEnabled: boolean;
  weaponFinish: keyof typeof finishes;
  weaponSheen: keyof typeof sheens;
  weaponUnusual: keyof typeof weaponEffects;
}

const gold: Record<string,string> = {
  'models/weapons/v_rocketlauncher/v_rocketlauncher01':'gold-pov-rocket',
  'models/weapons/v_stickybomb_launcher/v_stickybomb_launcher':'gold-pov-sticky',
  'models/weapons/v_grenadelauncher/v_grenadelauncher':'gold-pov-grenade',
  'models/weapons/c_models/c_rocketlauncher/c_rocketlauncher':'gold-rocket',
  'models/weapons/c_models/c_grenadelauncher/c_grenadelauncher':'gold-grenade',
  'models/weapons/c_models/c_stickybomb_launcher/c_stickybomb_launcher':'gold-sticky',
};
const sheenColors = {off:0, deadly:0xffed38, manndarin:0xff8725, mean:0x95ff15,
  agony:0x12ffc5, villain:0x9b42ff, hotrod:0xff45aa};
const textures = new Map<string, THREE.Texture | null>();
function finishTexture(key: string) {
  if (!textures.has(key)) {
    textures.set(key,null);
    const loaded = beginRenderAsset();
    new THREE.TextureLoader().load('/api/tf2/weapon-finish/'+key, texture => {
      loaded();
      texture.flipY=false;
      texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
      texture.colorSpace=THREE.SRGBColorSpace;
      texture.needsUpdate=true;
      textures.set(key,texture);
    },undefined,loaded);
  }
  return textures.get(key);
}

export const weaponUniforms = `
  #ifdef WEAPON_SURFACE
    uniform sampler2D uPaintMap;
    uniform sampler2D uGoldEnv;
    uniform bool uHasEnv;
    uniform int uPaintMode;
    uniform vec3 uSheen;
    uniform float uWeaponTime;
    varying float vSweep;
    vec3 weaponSurface(vec3 stock, vec2 uv, vec3 normal) {
      vec3 base = stock;
      if (uPaintMode == 1) {
        vec4 gold = texture2D(uPaintMap,uv);
        float highlight = pow(max(0.,dot(normal,normalize(vec3(.38,.67,.64)))),18.);
        base = gold.rgb + vec3(.94,.69,.24)*gold.a*highlight;
        if (uHasEnv) {
          vec3 r=reflect(vec3(0.,0.,-1.),normal);
          vec3 a=abs(r); vec2 st; float face;
          if(a.x>=a.y && a.x>=a.z){face=r.x>0.?0.:1.;st=vec2(-sign(r.x)*r.z,-r.y)/a.x;}
          else if(a.y>=a.z){face=r.y>0.?2.:3.;st=vec2(r.x,sign(r.y)*r.z)/a.y;}
          else {face=r.z>0.?4.:5.;st=vec2(sign(r.z)*r.x,-r.y)/a.z;}
          vec2 uvFace=clamp(st*.5+.5,.004,.996);
          base+=texture2D(uGoldEnv,vec2((face+uvFace.x)/6.,uvFace.y)).rgb*vec3(2.5,2.5,1.15)*gold.a;
        }
      }
      if (uPaintMode == 2) {
        float detail = dot(stock,vec3(.23,.67,.1));
        base = texture2D(uPaintMap,uv*2.).rgb * clamp(.46+detail*2.,.46,1.4);
      }
      float sweep = fract(uWeaponTime / 3.) * 5. - 1.7;
      float band = max(0.,1.-abs(vSweep-sweep)*4.);
      return base + uSheen * band * band * (.32 + .8*dot(base,vec3(.3,.6,.1)));
    }
  #endif
`;
const moteColors = {hot:0xff8835,cool:0x74bfff,isotope:0x92ff40};

// Use the weapon mesh's own skinning and projection for animated particle emitters.
export class WeaponSurface {
  private motes?: THREE.Points<THREE.BufferGeometry,THREE.ShaderMaterial>;
  constructor(private mesh: THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial[]>,
    private names: string[], private pov: boolean) {
    mesh.material.forEach((m,i)=>{
      if (!names[i]?.includes('weapons/')) return;
      m.defines={...m.defines, WEAPON_SURFACE:1};
      Object.assign(m.uniforms,{
        uPaintMap:{value:m.uniforms.uMap.value},uPaintMode:{value:0},
        uGoldEnv:{value:m.uniforms.uMap.value},uHasEnv:{value:false},
        uSheen:{value:new THREE.Color(0)},uWeaponTime:{value:0},
      });
    });
  }

  update(settings: WeaponAppearance, time: number, blue: boolean, opacity=1) {
    const finish=settings.weaponSkinsEnabled ? settings.weaponFinish : 'stock';
    this.mesh.material.forEach((m,i)=>{
      const u=m.uniforms;
      if (!u.uSheen) return;
      const key=finish==='australium' ? gold[this.names[i]] :
        finish==='jungle' || finish==='desert' ? finish : undefined;
      const texture=key && finishTexture(key);
      u.uPaintMap.value=texture || u.uMap.value;
      u.uPaintMode.value=texture ? (finish==='australium' ? 1 : 2) : 0;
      const env=key && finish==='australium' && finishTexture('gold-reflection');
      u.uGoldEnv.value=env || u.uMap.value;
      u.uHasEnv.value=Boolean(env);
      u.uSheen.value.setHex(settings.weaponSheen==='team' ? (blue ? 0x608aff : 0xff4840) : sheenColors[settings.weaponSheen]);
      u.uWeaponTime.value=time;
    });
    const effect=settings.weaponUnusual;
    if (effect!=='off' && !this.motes) this.createMotes();
    if (this.motes) {
      this.motes.visible=effect!=='off';
      if (effect!=='off') {
        const u=this.motes.material.uniforms;
        u.uMoteTime.value=time;
        u.uIsotope.value=Number(effect==='isotope');
        u.uMoteColor.value.setHex(moteColors[effect]);
        u.uMoteOpacity.value=opacity;
      }
    }
  }

  private createMotes() {
    const src=this.mesh.geometry;
    const group=src.groups.filter(g=>this.mesh.material[g.materialIndex ?? 0]?.defines?.WEAPON_SURFACE)
      .sort((a,b)=>b.count-a.count)[0];
    if (!group || !src.index) return;
    const parent=this.mesh.material[group.materialIndex ?? 0];
    const geometry=new THREE.BufferGeometry();
    for (const name of ['position','normal','uv','skinIndex','skinWeight']) {
      if (src.attributes[name]) geometry.setAttribute(name,src.attributes[name]);
    }
    const indices=Array.from({length:28},(_,i)=>src.index!.getX(group.start+Math.floor((i+.5)*group.count/28)));
    geometry.setIndex(indices);
    const vertex=parent.vertexShader.replace('void main()',`
      uniform float uMoteTime, uIsotope; varying float vLife;
      void main()`).replace(/}\s*$/, `
        float seed=fract(sin(dot(position.xy,vec2(12.91,78.23)))*43758.5);
        vLife=fract(uMoteTime*.92+seed);
        float radius=${this.pov?'1.4':'4.0'};
        vec2 drift=vec2(sin(seed*30.+vLife*4.)*.45,vLife+.12);
        drift=mix(drift,vec2(cos(seed*30.+vLife*5.),sin(seed*30.+vLife*5.))*(.3+vLife),uIsotope);
        gl_Position.xy += drift*radius*
          vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
        gl_PointSize=clamp((1.+vLife)*${this.pov?'132.':'650.'}/max(1.,gl_Position.w),1.,22.);
      }`);
    const material=new THREE.ShaderMaterial({vertexShader:vertex, defines:{...parent.defines},
      uniforms:{...parent.uniforms,uMoteTime:{value:0},uIsotope:{value:0},uMoteColor:{value:new THREE.Color()},uMoteOpacity:{value:1}},
      fragmentShader:`varying float vLife;uniform vec3 uMoteColor;uniform float uMoteOpacity;
        void main(){float d=length(gl_PointCoord-.5)*2.;float a=(1.-smoothstep(.1,1.,d))*sin(vLife*3.14159);
        gl_FragColor=vec4(mix(uMoteColor,vec3(1.),.2*(1.-d)),a*.62*uMoteOpacity);}`,
      transparent:true,depthWrite:false});
    this.motes=new THREE.Points(geometry,material);
    this.motes.frustumCulled=false;
    this.motes.renderOrder=this.pov ? 1000 : 10;
    this.mesh.add(this.motes);
  }

  dispose() {
    if (this.motes) {
      this.mesh.remove(this.motes);
      // Vertex attributes belong to the shared TF2 model.
      for (const name of Object.keys(this.motes.geometry.attributes)) this.motes.geometry.deleteAttribute(name);
      this.motes.geometry.dispose();
      this.motes.material.dispose();
    }
  }
}
