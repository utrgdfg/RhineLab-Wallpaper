// Folia-RhineLab adaptation of Rhine Lab Music (Apache-2.0), derived from RhineLabUI (MIT).
// Use Folia identities, system fonts and Folia labels.
// Folia-RhineLab: full-color artwork and instanced archive edge labels.
import {
  SpineAtlas, SpineInk, createSpineGeometry, setSpineSlot, drawFallback,
  FALLBACK_W, FALLBACK_H, getPersistentCover, createCoverGeometry,
  COVER_POSITION,
} from './spines'
import { CassetteMechanism } from './cassette-mechanism'
import * as THREE from "three";
import { ArchiveVisibility } from "./archive-visibility";
import {
  ArchiveDrawCoverage,
  ArchiveShadowCoverage,
} from "./archive-draw-coverage";
import { InstanceUpdates } from "./instance-updates";
import { RenderState } from "./render-state";
import { SharedDepthAO, SharedDepthBokeh } from "./shared-depth";
import { disposeThreeTree } from "./three-resources";
import { ThemeWave } from "./theme-motion";
import { themeMaterial, themeEnvironment } from "./theme-material";
import {
  RhythmMotion,
  rhythmFalloff,
  rhythmDisplacement,
  quietBands,
  type MusicBands,
  type RhythmStyle,
} from "./archive-play-motion";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { createArchiveLighting, type LightingLook } from "./archive-lighting";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { normalizeQuality, type RenderQuality } from "./render-quality";
import {
  applyTextureQuality,
  createAntialiasedComposer,
  createDitheredOutputPass,
  createSmaaPass,
  resizeQuality,
} from "./quality-renderer";
import { CardAppearance, type GlassStyle } from "./appearance";
import { configureInternalOptics } from "./internal-optics";
import { DecryptionController } from "./decryption";
import { ArchiveCatalog } from "./data";
import {
  cellKey,
  sameCell,
  selectionCell,
  fileAtCell,
  poolCell,
  LOOP_COLUMNS,
  LOOP_ROWS,
  COLUMN_SPACING,
  ROW_SPACING,
  SHEET_DEPTH_SCALE,
  SHELF_LIFT,
  shelfCamera,
  type ArchiveCell,
  type ArchiveNavigation,
} from "./archive-loop";
import { arrivalWave, waveDuration, waveDistance, waveTravel } from "../startup/arrival.mjs";
import { labelMarkSvg } from "./brand";
import { archiveFraming } from "./viewport-layout";
import {
  ArchiveDrag,
  ArchivePlaneMomentum,
  type DragAxis,
  type DragProjection,
  type DragPosition,
} from "./archive-drag";
import { assetUrl as publicAsset } from "./asset-url";
import {
  fullMotion,
  type MotionPreferences,
} from "./motion-preferences";
import type { RhineNowPlaying, RhineCollection } from "../types";
import {
  baselineSelectionWave,
  rippleEnvelope,
  settlingWave,
  shelfHeight,
  damp,
  columnStrength,
  idleWave,
  INSPECTION_LIFT,
  returnStep,
} from "./motion";
import {FilmStack,ResinLight} from "./resin";
import {PROFILE_END,FILE_DURATION,filingMotion,profileFrame,profileMotion,profileStrip,ProfilePlane} from "./profile";
import {FilmShot, opticalCue, shotEnd} from "./film-shot";
import type {SpindleShot} from "./study-passage";

const ease = (t: number) => {
  t = THREE.MathUtils.clamp(t, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
// Cache raw GLB bytes across Folia home tab unmount/remount cycles (e.g. returning from fullscreen lyrics).
const cachedGlbBuffers = new Map<string, Promise<ArrayBuffer>>();
// Front bounds measured on the polymer opening in archive-cassette.glb.
// The source insert leaves a .001 gap and has a .0008 bevel. At shelf
// distance these turn into isolated specular pixels along the lower seam.
// Match the opening exactly; the assembly viewer keeps its separate GLB.
function createShelfInlay() {
  const left = -2.2839770317077637, right = -2.0339770317077637;
  const bottom = 3.4750967025756836, top = 3.7, front = .206, back = .202;
  return new THREE.BoxGeometry(right-left,top-bottom,front-back)
    .translate((left+right)/2,(bottom+top)/2,(front+back)/2);
}

// One continuous volume for ordinary rack cards. No internal reflective seam.
// Preserve the carrier back (-.13) and clearance below the screw caps (.206).
function createSeamlessShelfPolymer() {
  return new THREE.BoxGeometry(4.986, 3.68, 0.332).translate(0, 1.85, 0.036);
}

function loadCachedGlb(url: string) {
  let promise = cachedGlbBuffers.get(url);
  if (!promise) {
    promise = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`GLB HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .catch((err) => {
        cachedGlbBuffers.delete(url);
        throw err;
      });
    cachedGlbBuffers.set(url, promise);
  }
  return promise.then(
    (buf) =>
      new Promise<Awaited<ReturnType<GLTFLoader["loadAsync"]>>>(
        (resolve, reject) => {
          new GLTFLoader().parse(buf.slice(0), "", resolve, reject);
        },
      ),
  );
}
// The supplied cassette and exploded GLBs bake the same static double ring
// into several surfaces. Only the assembly splits the rim and the lenses.
// Retain the perimeter and registration cuts on the combined cassette mesh.
const staticOptics = new Set(["Subsurface_Optics","Optical_Film","Optical_Film_Edge","Amber_Optical_Inlay"]);
function retainFrame(geometry: THREE.BufferGeometry) {
  const p=geometry.getAttribute("position"), index=geometry.index;
  const keep:number[]=[];
  for(let i=0;i<(index?.count??p.count);i+=3){
    const a=index?index.getX(i):i,b=index?index.getX(i+1):i+1,c=index?index.getX(i+2):i+2;
    const x=(p.getX(a)+p.getX(b)+p.getX(c))/3,y=(p.getY(a)+p.getY(b)+p.getY(c))/3;
    if(Math.hypot(x+.425,y-1.8)<1.01 || Math.hypot(x-1.125,y-2.455)<.61)continue;
    keep.push(a,b,c);
  }
  geometry.setIndex(keep);
}

// In archive-cassette.glb the database text shares a mesh with the
// internal ceramic parts. Only its raised print sits above the front plate.
function retainCeramic(geometry: THREE.BufferGeometry) {
  const p = geometry.getAttribute("position"), index = geometry.index;
  const keep: number[] = [];
  for (let i=0; i<(index?.count ?? p.count); i+=3) {
    const a=index?index.getX(i):i, b=index?index.getX(i+1):i+1, c=index?index.getX(i+2):i+2;
    if (Math.min(p.getZ(a),p.getZ(b),p.getZ(c)) <= .218) keep.push(a,b,c);
  }
  geometry.setIndex(keep);
}

export class ArchiveScene {
  private disposed = false;
  private coverGeneration = 0;
  private inputEvents = new AbortController();
  private snapCamera = false;
  private entranceWave?: ArchiveCell & { seconds: number };
  get arrivalActive() { return !!this.entranceWave; }
  startArrivalWave() {
    if (!this.reduced) this.entranceWave = { ...this.selectedCell, seconds: 0 };
  }
  // Folia mounts directly on the selected song, even hundreds of rows into a queue.
  snapToArchive() {
    this.setMode("archive");
    const chosen = this.cellPosition(this.selectedCell);
    this.columnCamera.value = chosen.x;
    this.rail.value = -2.17 - chosen.z;
    this.shoulder.value = this.selectedCell.row;
    this.laneFocus.value = this.selectedCell.lane;
    this.lift.value = this.pv ? SHELF_LIFT : .4;
    for (const spring of [this.columnCamera, this.rail, this.shoulder, this.laneFocus, this.lift])
      spring.velocity = 0;
    this.archiveMomentum = null;
    this.pulses = [];
    this.pendingPulse = null;
    this.hoverLifts.clear();
    this.rotation = this.detail = 0;
    this.studyTurn = this.studyPause = this.studyReadout = this.sectionTime = 0;
    this.profile=false;
    this.filingPath=false;
    this.shotSkipped = false;
    this.film?.release();
    this.returnY = null;
    this.reveal = this.targetReveal;
    this.entranceWave = undefined;
    this.snapCamera = true;
    this.renderState.invalidate();
  }
  dispose() {
    if (this.disposed) return;
    this.clearReturnCheck();
    this.disposed = true;
    this.spines?.clear();
    this.spineInk.dispose();
    this.film?.dispose();
    this.resin.texture.dispose();
    this.films=undefined;
    this.abortCover();
    this.assemblyUpgrade = undefined;
    this.mediaCoverCanvas.width = this.mediaCoverCanvas.height = 1;
    this.inputEvents.abort();
    this.cancelPointer();
    const disposedMaterials = disposeThreeTree(this.scene);
    (this.scene.userData.environmentTarget as THREE.WebGLRenderTarget | undefined)?.dispose();
    this.scene.userData.environmentTarget = undefined;
    this.appearance.disposeSources(disposedMaterials);
    this.labelTexture?.dispose();
    this.mediaCoverTexture?.dispose();
    this.mediaTopSpineTexture?.dispose();
    this.labelMark.onload = this.labelMark.onerror = null;
    this.lastCoverImage = undefined;
    this.model.clear();
    this.outgoing = [];
    this.instances = [];
    this.shadowCoverage = undefined;
    this.assemblyTemplate?.then(disposeThreeTree).catch(() => {});
    this.assemblyTemplate = undefined;
    this.light.shadow.map?.dispose();
    for (const pass of this.composer.passes) pass.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    if (!this.renderer.getContext().isContextLost()) this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.loaded = false;
  }
  uiOnlyParallax = false;
  private theme = new ThemeWave();
  private themeClock = 0;
  private subduedIndex = { value: 0 };
  private themeAttribute?: THREE.InstancedBufferAttribute;
  get themeAmount() {
    return this.theme.background(this.themeClock);
  }
  private darkMode = false;
  setTheme(dark: boolean, immediate = false) {
    this.darkMode = dark;
    this.theme.set(
      dark,
      this.themeClock,
      this.selectedCell,
      immediate || this.reduced,
    );
    this.spines?.setDark(dark);
    this.setSpineLyric(this.spineLine);
    this.paintTopSpine(this.lastCoverImage);
    this.renderState.invalidate();
  }
  private playfield = {
    enabled: false,
    bands: quietBands(),
    accents: quietBands(),
    strength: 1,
    flatten: 0,
    target: null as string | null,
    breathing: true,
  };
  private flatMix = 0;
  private rhythm = new RhythmMotion();
  private rhythmRange = .76;
  private rhythmGain = 1;
  private targetRange = .76;
  setRhythmRange(range: number) { this.targetRange = range; }
  private rhythmStyle: RhythmStyle = "legacy";
  setRhythmStyle(style: RhythmStyle) {
    this.rhythmStyle = style;
  }
  setPlayfield(
    enabled: boolean,
    bands: MusicBands,
    strength: number,
    flatten: number,
    target: string | null,
    breathing = true,
    accents = bands,
  ) {
    const play = this.playfield;
    play.enabled = enabled; play.bands = bands; play.accents = accents; play.strength = strength;
    play.flatten = flatten; play.target = target; play.breathing = breathing;
  }
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  // The reference uses a long lens 41–140 units from the cassette. A 0.1 near
  // plane quantizes adjacent optical layers to the same depth (visible shimmer).
  // All visible foreground geometry is beyond 5; retain the framing and lens.
  readonly camera = new THREE.PerspectiveCamera(34, 16 / 9, 5, 300);
  private composer: EffectComposer;
  private ao: SharedDepthAO;
  private bokeh: SharedDepthBokeh;
  private spines?: SpineAtlas;
  private spineInk = new SpineInk();
  private spineLine = "";
  setSpineLyric(line: string) {
    this.spineLine = line;
    const song = this.playbackMedia;
    if (this.spineInk.setLine(song?.id ?? "-1", song?.title ?? "", line, this.darkMode))
      this.renderState.invalidate();
  }
  private instances: THREE.InstancedMesh[] = [];
  private matrixUpdates?: InstanceUpdates;
  private themeUpdates?: InstanceUpdates;
  private renderState = new RenderState();
  private shadowState = new RenderState();
  private visibility = new ArchiveVisibility();
  private drawCoverage = new ArchiveDrawCoverage();
  private shadowCoverage?: ArchiveShadowCoverage;
  private instanceCapacity = LOOP_COLUMNS * LOOP_ROWS;
  private drawnCells: ArchiveCell[] = [];
  private model = new THREE.Group();
  private mechanism?: CassetteMechanism;
  private accentHex = "#c9621d";
  private glass: GlassStyle = "classic";
  setGlass(style: GlassStyle) {
    this.glass = style;
    this.appearance.setGlass(style, false, false);
    this.renderState.invalidate();
  }
  setPaused(paused: boolean) {
    this.spines?.setPaused(paused);
    if (paused) this.clearReturnCheck();
    else this.checkAfterReturn();
    if (paused) {
      this.cancelPointer();
      this.abortCover();
    } else if (!this.lastCoverImage && this.mediaArchive?.coverUrl) {
      this.frontDecalsDirty = true;
    }
  }
  // Localized spill from the raised slot. One uniform for the entire array.
  private resin=new ResinLight();
  private arrayIvoryMat?: THREE.MeshPhysicalMaterial;
  private readonly slotSource=new THREE.Vector3();
  private films?:FilmStack;
  private readonly shelfFog=new THREE.Color("#f1cfb4");
  setAccentColor(hex: string) {
    if (hex && hex !== this.accentHex) {
      this.accentHex = hex;
      // Never repaint all 512 spine atlas tiles on song selection; only refresh the hero top spine.
      this.paintTopSpine(this.lastCoverImage);
    }
  }
  private applyAntialiasStyle() {
    const wantAA = this.quality.antialias === "smaa";
    this.smaa.enabled = wantAA;
    const target = this.composer.renderTarget1;
    this.smaa.setSize(this.smaa.enabled ? target.width : 1, this.smaa.enabled ? target.height : 1);
    this.ao.kernelRadius = 0.38;
    this.ao.minDistance = 0.001;
    this.ao.maxDistance = 0.09;
    this.light.shadow.radius = 4.5;
    this.setGlass(this.glass);
    if (this.arrayIvoryMat) {
      this.arrayIvoryMat.roughness = 0.38;
    }
  }
  private appearance = new CardAppearance();
  private decryption = new DecryptionController();
  private cursor = new THREE.Vector2();
  private raycaster = new THREE.Raycaster();
  private dummy = new THREE.Object3D();
  private cells: ArchiveCell[] = [];
  private selectedCell: ArchiveCell = { lane: 2, row: 12 };
  private looping = false;
  private coordinateOrigin: ArchiveCell = { lane: 0, row: 0 };
  private lift = { value: 0, velocity: 0 };
  private rail = { value: 0, velocity: 0 };
  private shoulder = { value: 12, velocity: 0 };
  private laneFocus = { value: 2, velocity: 0 };
  private columnCamera = { value: 0, velocity: 0 };
  private returnY: number | null = null;
  private canInspect = false;
  private clearance = 0;
  private pulseGain = 1;
  private idleGain = 0;
  private idleAmount = 1;
  setIdleAmount(value:number){ this.idleAmount=THREE.MathUtils.clamp(value,0,1.8); }
  private lastInteraction = 0;
  private cameraAim = new THREE.Vector3();
  private outgoing: {
    group: THREE.Group;
    slot: number;
    cell: ArchiveCell;
    lift: { value: number; velocity: number };
    returnY: number | null;
    clarity: number;
  }[] = [];
  private pulses: { row: number; lane: number; time: number }[] = [];
  private pendingPulse: ArchiveCell | null = null;
  private selectedSlot = 0;
  private detail = 0;
  private targetDetail = 0;
  private reveal = 0;
  private targetReveal = 0;
  private last = 0;
  private pointer = new THREE.Vector2();
  private dragging = false;
  private hoverCell: ArchiveCell | null = null;
  private hoverLifts = new Map<string, number>();
  private archiveDrag = new ArchiveDrag();
  private dragTrack: DragPosition | null = null;
  private navigatingDrag = false;
  private glideVelocity = { lane: 0, row: 0 };
  private glideMix = 0;
  private archiveMomentum: {
    motion: ArchivePlaneMomentum;
    time: number;
  } | null = null;
  private holdingArchive = false;
  private cancelPointer = () => {};
  private rotation = 0;
  private targetRotation = 0;
  private light: THREE.DirectionalLight;
  private clock = 0;
  private loaded = false;
  private labelCanvas = document.createElement("canvas");
  private labelTexture?: THREE.CanvasTexture;
  private mediaLabel?: THREE.Mesh;
  private labelDirty = false;
  private lastLabelKey = "";
  private labelMark = new Image();
  private labelMarkUrl = "";
  setLogoMark(dataUrl: string) {
    if (!dataUrl || dataUrl === this.labelMarkUrl) return;
    this.labelMarkUrl = dataUrl;
    const img = new Image();
    img.onload = () => {
      if (this.disposed || this.labelMarkUrl !== dataUrl) return;
      this.labelMark = img;
      this.lastLabelKey = "";
      this.drawLabel(this.selectedRecord);
      this.renderState.invalidate();
    };
    img.onerror = () => {
      img.onload = img.onerror = null;
    };
    img.src = dataUrl;
  }
  private selectedRecord = 0;
  private playbackMedia?: RhineNowPlaying;
  private mediaArchive?: RhineNowPlaying;
  private mediaFromLibrary = false;
  private mediaPlaylist = "";
  private mediaQueueCount = 0;
  private mediaProgressStamp = 0;
  private mediaProgressPaint = -1;
  private modelShell?: THREE.Mesh;
  private boundsDirty = true;
  private lastHoverPick = 0;
  private cachedRect: DOMRect | null = null;
  private frontDecalsDirty = false;
  private coverRequest?: HTMLImageElement;
  private coverPending?: Promise<void>;
  private coverFailed = "";
  private coverAfter = 0;
  private mediaCoverCanvas = document.createElement("canvas");
  private mediaCoverTexture?: THREE.CanvasTexture;
  private mediaCover?: THREE.Mesh;
  private mediaTopSpineCanvas = document.createElement("canvas");
  private mediaTopSpineTexture?: THREE.CanvasTexture;
  private mediaTopSpine?: THREE.Mesh;
  private lastCoverImage?: HTMLImageElement;
  private motion: MotionPreferences = fullMotion();
  private motionReduced = false;
  private spectrumPoint = new THREE.Vector3();
  private aimPoint = new THREE.Vector3();
  private viewRay = new THREE.Vector3();
  private outgoingProtected: string[] = [];
  private viewRight = new THREE.Vector3();
  private viewUp = new THREE.Vector3();
  private detailPoint = new THREE.Vector3();
  private eyePoint = new THREE.Vector3();
  private viewRayProfile = new THREE.Vector3(.535,.004,.845).normalize();
  private detailDirection = new THREE.Vector3();
  private studyTurn = 0;
  private studyPause = 0;
  private studyReadout = 0;
  private shotSkipped = false;
  private film?:FilmShot;
  private sectionStrip=profileStrip();
  private sectionPlane=new ProfilePlane();
  private preferProfile=true;
  private profile=false;
  private sectionTime=0;
  private sectionStart=SHELF_LIFT;
  private filingPath=false;
  private sectionPose=profileMotion(0);
  get profileCue(){return this.sectionPose}
  profileSlide=0;
  setProfile(enabled:boolean){this.preferProfile=enabled;this.invalidate()}
  get profileActive(){return this.profile && !!this.targetDetail}
  get profileReturning(){return this.profile && !this.targetDetail && this.sectionTime>0}
  get profileTransform(){
    return this.sectionPlane.project(this.model,this.camera,this.container.clientWidth,this.container.clientHeight);
  }
  private printLevel = 0;
  private wantPrint = 0;
  private wantCover = 0;
  setShowMusic(show:boolean,showCover=show){
    this.wantPrint=Number(show);
    this.wantCover=Number(showCover);
  }
  private pv = true;
  setFilmLayout(enabled: boolean) { this.pv = enabled; this.invalidate(); }
  private worldUp = new THREE.Vector3(0,1,0);
  private fixedCells = Array.from({length:160},(_,i)=>poolCell(i))
    .sort((a,b)=>a.lane-b.lane || b.row-a.row);
  private silence = quietBands();
  private quality = normalizeQuality(undefined);
  private appliedQuality = "";
  private smaa: ReturnType<typeof createSmaaPass>;
  private aoKernelSize = 32;
  onSelect?: (index: number, cell?: ArchiveCell) => void;
  onHover?: (index: number | null) => void;
  onNavigate?: (axis: "row" | "lane", direction: number) => void;
  onPlay?: (index: number, cell: ArchiveCell) => void;
  onContextLost?: () => void;
  onBlankReturn?: () => void;
  private returnChecks = 0;
  private returnProbe?: { buffer: WebGLBuffer; fence: WebGLSync; polls: number };
  private clearReturnCheck() {
    const probe = this.returnProbe;
    this.returnProbe = undefined;
    this.returnChecks = 0;
    if (probe && !this.isContextLost) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      gl.deleteSync(probe.fence);
      gl.deleteBuffer(probe.buffer);
    }
  }
  checkAfterReturn() {
    this.clearReturnCheck();
    this.returnChecks = 2;
    this.invalidate();
  }
  // A valid context can still present black after reattachment. Sample only
  // on return, before the browser discards the default framebuffer. Poll the
  // fence on later frames rather than synchronously stalling the renderer.
  private checkReturnFrame() {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (this.isContextLost) return;
    this.renderState.invalidate();
    const probe = this.returnProbe;
    if (!probe) {
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      if (!w || !h) {
        if (--this.returnChecks) this.resize();
        else this.onBlankReturn?.();
        return;
      }
      const buffer = gl.createBuffer();
      if (!buffer) { this.returnChecks = 0; return; }
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, 12, gl.STREAM_READ);
      for (let i = 0; i < 3; i++) {
        gl.readPixels(Math.floor(w * (i + 1) / 4), Math.floor(h / 2),
          1, 1, gl.RGBA, gl.UNSIGNED_BYTE, i * 4);
      }
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (fence) this.returnProbe = { buffer, fence, polls: 0 };
      else { gl.deleteBuffer(buffer); this.returnChecks = 0; }
      return;
    }
    const status = gl.clientWaitSync(probe.fence, 0, 0);
    if (status === gl.TIMEOUT_EXPIRED) {
      // A stalled readback must not keep an otherwise idle scene rendering.
      if (++probe.polls >= 30) this.clearReturnCheck();
      return;
    }
    if (status === gl.WAIT_FAILED) { this.clearReturnCheck(); return; }
    const pixels = new Uint8Array(12);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, probe.buffer);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixels);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const remaining = this.returnChecks - 1;
    this.clearReturnCheck();
    if (pixels.some((v, i) => i % 4 !== 3 && v !== 0)) return;
    if (!remaining) { this.onBlankReturn?.(); return; }
    this.returnChecks = remaining;
    this.resize();
    this.invalidate();
  }
  private contextLost = false;
  get isContextLost() {
    if (this.disposed) return false;
    if (this.contextLost) return true;
    try {
      return Boolean(this.renderer.getContext()?.isContextLost?.());
    } catch {
      return true;
    }
  }
  invalidate() {
    this.renderState.invalidate();
    this.shadowState.invalidate();
  }
  constructor(
    private container: HTMLElement,
    private readonly selectionPulse = baselineSelectionWave,
    private readonly deferSelectionPulse = false,
    _lightingLook: LightingLook = "baseline",
    readonly catalog = new ArchiveCatalog(),
  ) {
    const initW = Math.max(1, container.clientWidth);
    const initH = Math.max(1, container.clientHeight);
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    // resizeQuality allocates the actual drawing buffer before warm-up.
    // Don't allocate a temporary screen-scaled MSAA canvas during loading.
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = true;
    // All composer passes see the same geometry within one application frame.
    // Generate the shadow map in the beauty pass and reuse it in depth/normal passes.
    this.renderer.shadowMap.autoUpdate = false;
    // Three r183 already maps the old PCFSoft enum to this same PCF path.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.domElement.setAttribute(
      "aria-label",
      "三维音乐档案，使用翻页和抽取按钮浏览",
    );
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.addEventListener(
      "webglcontextlost",
      (event) => {
        event.preventDefault();
        if (this.disposed) return;
        this.contextLost = true;
        this.clearReturnCheck();
        this.renderState.invalidate();
        this.shadowState.invalidate();
        this.onContextLost?.();
      },
      { signal: this.inputEvents.signal },
    );
    this.scene.background = new THREE.Color("#f4ece7");
    // The frame updates world matrices once after simulation; subsequent
    // beauty, normal, depth and transmission renders reuse those same matrices.
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.fog = new THREE.Fog("#f4ece7", 22, 47);
    this.light = createArchiveLighting(this.renderer, this.scene, _lightingLook);
    this.light.castShadow = true;
    this.scene.add(this.resin.lamp);
    Object.assign(this.light.shadow.camera, {
      left: -16,
      right: 16,
      top: 15,
      bottom: -15,
      near: 0.1,
      far: 45,
    });
    this.light.shadow.mapSize.set(2048, 2048);
    this.light.shadow.normalBias = 0.035;
    this.light.shadow.bias = -0.0003;
    this.light.shadow.radius = 4.5;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(200, 200),
      new THREE.MeshStandardMaterial({ color: "#d8c9b9", roughness: 0.95 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.name = "archive-floor";
    floor.position.y = -4.63;
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.camera.position.set(-62.26, 35.98, 43.28);
    this.cameraAim.set(-0.5, 1.1, 0.4);
    this.camera.fov = 6.15;
    this.camera.lookAt(this.cameraAim);
    this.composer = createAntialiasedComposer(
      this.renderer,
      initW,
      initH,
      true,
    );
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.smaa = createSmaaPass(this.renderer);
    this.ao = new SharedDepthAO(
      this.scene,
      this.camera,
      initW,
      initH,
      this.aoKernelSize,
      this.renderer.extensions.has('EXT_color_buffer_float'),
    );
    this.ao.kernelRadius = 0.38;
    this.ao.minDistance = 0.001;
    this.ao.maxDistance = 0.09;
    this.composer.addPass(this.ao);
    this.bokeh = new SharedDepthBokeh(
      this.scene,
      this.camera,
      {
        focus: 25,
        aperture: 0.0018,
        maxblur: 0.011,
      },
      () => this.ao,
    );
    this.composer.addPass(this.bokeh);
    this.composer.addPass(createDitheredOutputPass());
    this.smaa.enabled = false;
    this.composer.addPass(this.smaa);
    this.bindPointer();
    this.syncMediaDossier();
  }
  async load(assetUrl = publicAsset("assets/archive-cassette.glb")) {
    const initialMark =
      this.labelMarkUrl ||
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(labelMarkSvg)}`;
    this.labelMarkUrl = initialMark;
    this.labelMark.src = initialMark;
    try {
      await this.labelMark.decode();
    } catch {}
    if (this.disposed) return;
    const gltf = await loadCachedGlb(assetUrl);
    if (this.disposed) {
      disposeThreeTree(gltf.scene);
      return;
    }
    gltf.scene.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    gltf.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) meshes.push(o);
    });
    const count = LOOP_COLUMNS * LOOP_ROWS;
    for (let index = 0; index < count; index++) {
      const cell = poolCell(index);
      this.cells.push(cell);
    }
    for (const mesh of meshes) {
      const source = mesh.material as THREE.MeshStandardMaterial;
      const name = source.name.replace(/\.\d+$/, "");
      if (staticOptics.has(name)) continue;
      const geom = name === "Index_Inlay"
        ? createShelfInlay()
        : mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      if (name === "Optical_Edges") retainFrame(geom);
      if (name === "Internal_Ceramic") retainCeramic(geom);
      const mat = name==="Index_Inlay" ? new THREE.MeshPhysicalMaterial({
        name:source.name,roughness:source.roughness,metalness:source.metalness,
        transmission:.001,thickness:.02,ior:1.46
      }) : source.clone() as THREE.MeshPhysicalMaterial;
      mat.envMapIntensity = 0.6;
      if (name === "Frosted_Polymer") {
        mat.color.set("#fffdfa");
        mat.transmission = 0.9;
        mat.thickness = 0.12;
        mat.roughness = 0.21;
        mat.ior = 1.46;
        mat.attenuationColor = new THREE.Color("#eee6df");
        mat.attenuationDistance = 2;
      }
      if (name === "Internal_Ceramic") {
        mat.color.set("#c7beb6");
        mat.roughness = 0.6;
      }
      if (name === "Printed_Label") mat.color.set("#eae5dc");
      if (name === "Case_Engraving" || name === "Moulded_Lettering") {
        mat.color.set("#92867b");
        mat.metalness=.32;
        mat.roughness=.3;
      }
      if (name === "Case_Engraving_Highlight") {
        mat.color.set("#fff8ef");
        mat.metalness=.47;
        mat.roughness=.16;
      }
      if (name === "Ivory_Edges") {
        mat.color.set("#f0e7df");
        mat.roughness = 0.31;
        mat.transmission = 0.65;
        mat.thickness = 0.04;
      }
      if (name === "Optical_Diffuser") {
        mat.color.set("#f2e9e3");
        mat.transmission = 0;
        mat.roughness = 0.7;
      }
      if (name === "Optical_Edges") {
        // Internal refractive shoulders must be in the opaque capture: WebGL's
        // screen-space transmission cannot recursively sample another glass mesh.
        mat.transmission = 0;
        mat.color.set("#b8a695");
        mat.roughness = 0.26;
        mat.metalness = 0.08;
      }
      // The flush insert shares the transmissive pass with its surrounding
      // cover, keeping it out of the captured background.
      if (name === "Index_Inlay") {
        mat.transparent = false;
        mat.opacity = 1;
        mat.depthWrite = true;
        mat.forceSinglePass = true;
        mat.color.set("#c6af90");
      }
      configureInternalOptics(name, mat);
      if (name === "Carbon_Ink") {
        geom.dispose();
        mat.dispose();
        continue;
      }
      const selectedMesh = new THREE.Mesh(geom, mat);
      selectedMesh.userData.surface = name;
      // The bare Printed_Label plate would leave a grey patch on a raised card.
      // The printed canvas has its own background and can stay without the plate.
      selectedMesh.userData.detailOnly = ![
        "Frosted_Polymer",
        "Ivory_Edges",
        "Titanium_Fasteners",
        "Index_Inlay",
        "Optical_Diffuser",
      ].includes(name);
      selectedMesh.castShadow = name === "Optical_Diffuser";
      if(selectedMesh.castShadow)selectedMesh.renderOrder=5;
      selectedMesh.receiveShadow = true;
      if (name === "Frosted_Polymer") this.modelShell = selectedMesh;
      this.model.add(selectedMesh);
      if (selectedMesh.userData.detailOnly) {
        this.appearance.register(name, mat);
        continue;
      }
      const arrayMat = mat.clone();
      if (name === "Frosted_Polymer") {
        arrayMat.transmission = 0.78;
        arrayMat.transparent = false;
        arrayMat.color.set("#fff7ed");
        arrayMat.onBeforeCompile = (shader) => {
          shader.vertexShader =
            "varying float vPanelHeight;\n" + shader.vertexShader;
          shader.vertexShader = shader.vertexShader.replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\nvPanelHeight = position.y / 3.7;",
          );
          shader.fragmentShader =
            "varying float vPanelHeight;\n" + shader.fragmentShader;
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <color_fragment>",
            "#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(0.40, 0.30, 0.20), vec3(1.0, 0.98, 0.94), smoothstep(0.1, 1.0, vPanelHeight));",
          );
        };
        arrayMat.roughness = 0.28;
        arrayMat.clearcoat = 0.3;
        arrayMat.clearcoatRoughness = 0.25;
      }
      if (name === "Optical_Diffuser") arrayMat.color.set("#916e54");
      if (name === "Ivory_Edges") {
        // Retain the low palette for the returning hero's material transition.
        // Only the full model has a separate frame.
        arrayMat.transmission = .72;
        arrayMat.thickness = .21;
        arrayMat.ior = 1.47;
        arrayMat.attenuationColor.set("#e7be96");
        arrayMat.attenuationDistance = 1.08;
        arrayMat.color.set("#eedaca");
        arrayMat.roughness = 0.38;
        this.arrayIvoryMat = arrayMat as THREE.MeshPhysicalMaterial;
        this.appearance.register(name, mat, arrayMat);
        continue;
      }
      if (name === "Index_Inlay") {
        arrayMat.color.set("#b6a58e");
        arrayMat.metalness = 0.05;
        this.appearance.register(name, mat, arrayMat);
        // Normal rack cards now use a solid seamless Frosted_Polymer plate without
        // the upper-left index cutout, so no extra instanced Index_Inlay mesh is needed.
        continue;
      }
      this.appearance.register(name, mat, arrayMat);
      this.themeAttribute ??= new THREE.InstancedBufferAttribute(
        new Float32Array(count),
        1,
      ).setUsage(THREE.DynamicDrawUsage);
      const instGeom = name === "Frosted_Polymer"
        ? createSeamlessShelfPolymer()
        : geom;
      instGeom.setAttribute("archiveTheme", this.themeAttribute);
      themeMaterial(arrayMat, name, true, this.subduedIndex, this.resin);
      const inst = new THREE.InstancedMesh(instGeom, arrayMat, count);
      // All surfaces move rigidly together; share the transform buffer on the GPU.
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      this.scene.add(inst);
      if(name==="Optical_Diffuser"){
        inst.renderOrder=4;
        this.films=new FilmStack(inst);
        // The closed rack's opaque-output glass already samples the entire
        // film stack in the transmission pass. Avoid compositing all layers
        // a second time under it. Keep the capture, shadow and open-file paths.
        inst.userData.excludeFromAO = true;
        let filmCount = 0;
        inst.onBeforeRender = renderer => {
          filmCount = inst.count;
          if (this.resin.arrayRack.value === 1 &&
              renderer.getRenderTarget() === this.composer.readBuffer) inst.count = 0;
        };
        inst.onAfterRender = () => { inst.count = filmCount; };
        this.shadowCoverage=new ArchiveShadowCoverage(inst);
        this.scene.add(this.shadowCoverage.mesh);
      }else{
        inst.instanceMatrix=this.instances[0]?.instanceMatrix ??
          inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.instances.push(inst);
      }
    }
    // The scene uses cloned geometry/materials. Release the loader's originals;
    // cloned materials retain any shared image textures until scene disposal.
    const sourceGeometries = new Set(meshes.map(mesh => mesh.geometry));
    const sourceMaterials = new Set(meshes.flatMap(mesh => Array.isArray(mesh.material) ? mesh.material : [mesh.material]));
    sourceGeometries.forEach(geometry => geometry.dispose());
    sourceMaterials.forEach(material => material.dispose());
    gltf.scene.clear();
    this.labelCanvas.width = 1024;
    this.labelCanvas.height = 440;
    this.labelTexture = new THREE.CanvasTexture(this.labelCanvas);
    this.labelTexture.colorSpace = THREE.SRGBColorSpace;
    this.labelTexture.anisotropy =
      this.renderer.capabilities.getMaxAnisotropy();
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.99, 0.46),
      new THREE.MeshBasicMaterial({
        map: this.labelTexture,
        toneMapped: false,
        transparent: true,
        depthWrite: false,
      }),
    );
    label.position.set(-1.36, 3.04, 0.255);
    label.userData.dynamicDecal = true;
    label.userData.excludeFromAO = true;
    label.userData.printedLabel = true;
    label.visible = false;
    this.mediaLabel = label;
    this.model.add(label);
    this.mediaCoverCanvas.width = this.mediaCoverCanvas.height = 1024;
    this.mediaCoverTexture = new THREE.CanvasTexture(this.mediaCoverCanvas);
    this.mediaCoverTexture.colorSpace = THREE.SRGBColorSpace;
    this.mediaCoverTexture.anisotropy =
      this.renderer.capabilities.getMaxAnisotropy();
    this.mediaCover = new THREE.Mesh(
      createCoverGeometry(),
      new THREE.MeshBasicMaterial({
        map: this.mediaCoverTexture,
        toneMapped: false,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.mediaCover.position.set(...COVER_POSITION);
    // The atlas print stays underneath the full-size photo during extraction and return.
    this.mediaCover.renderOrder = 3;
    this.mediaCover.visible = false;
    this.mediaCover.userData.dynamicDecal = true;
    this.mediaCover.userData.excludeFromAO = true;
    this.mediaCover.userData.keepColor = true;
    this.model.add(this.mediaCover);
    this.mediaTopSpineCanvas.width = FALLBACK_W;
    this.mediaTopSpineCanvas.height = FALLBACK_H;
    this.mediaTopSpineTexture = new THREE.CanvasTexture(this.mediaTopSpineCanvas);
    this.mediaTopSpineTexture.colorSpace = THREE.SRGBColorSpace;
    this.mediaTopSpineTexture.generateMipmaps = true;
    this.mediaTopSpineTexture.minFilter = THREE.LinearMipmapLinearFilter;
    this.mediaTopSpineTexture.magFilter = THREE.LinearFilter;
    this.mediaTopSpineTexture.anisotropy = 16;
    this.mediaTopSpine = new THREE.Mesh(
      createSpineGeometry(),
      this.spineInk.material(this.mediaTopSpineTexture),
    );
    this.mediaTopSpine.renderOrder = 2;
    this.mediaTopSpine.visible = false;
    this.mediaTopSpine.userData.dynamicDecal = true;
    this.mediaTopSpine.userData.excludeFromAO = true;
    this.mediaTopSpine.userData.topSpine = true;
    this.mediaTopSpine.userData.keepColor = true;
    this.model.add(this.mediaTopSpine);
    this.setGlass(this.glass);
    this.appearance.prepare(this.model,this.resin);
    this.appearance.apply(this.model, 0);
    this.mechanism = new CassetteMechanism();
    this.model.add(this.mechanism.root);
    this.syncMediaDossier();
    this.scene.add(this.model,this.sectionStrip.strip);
    this.model.position.copy(this.cellPosition(this.selectedCell));
    this.loaded = true;
  }

  private warmDeadline = 0;
  warmingUp(now: number) {
    if (!this.warmDeadline) return false;
    if (now < this.warmDeadline && this.renderer.info.programs?.some(p => !p.isReady())) return true;
    this.warmDeadline = 0;
    return false;
  }

  /** Compile the shelf and detail shaders together before first use. */
  warmUp() {
    if (!this.loaded || this.disposed) return;
    this.paintTopSpine(this.lastCoverImage || getPersistentCover(this.mediaArchive?.coverUrl));
    // Ensure detail-only interior meshes & mechanism compile during startup rather than mid-interaction.
    const savedVis: Array<[THREE.Object3D, boolean]> = [];
    for (const child of this.model.children) {
      if (child.userData.detailOnly && !child.visible) {
        savedVis.push([child, child.visible]);
        child.visible = true;
      }
    }
    if (this.mechanism && !this.mechanism.root.visible) {
      savedVis.push([this.mechanism.root, false]);
      this.mechanism.root.visible = true;
    }
    this.scene.updateMatrixWorld(true);
    // Compile the actual linear composer variant. Compiling to the
    // default sRGB framebuffer leaves the interior shaders cold on click.
    const target=this.renderer.getRenderTarget();
    try {
      this.renderer.setRenderTarget(this.composer.readBuffer);
      // Three's transmission capture draws the backs of double-sided glass
      // separately. compile(scene) only prepares the main side for opaque
      // output materials. Queue the missing variants before the first draw.
      const parallel = this.renderer.extensions.has("KHR_parallel_shader_compile");
      if (parallel && !this.renderer.extensions.has("WEBGL_multisampled_render_to_texture")) {
        this.scene.traverseVisible(object => {
          if (!(object instanceof THREE.Mesh)) return;
          const mat = object.material;
          if (!(mat.transmission > 0) || mat.side !== THREE.DoubleSide) return;
          mat.side = THREE.BackSide;
          mat.needsUpdate = true;
          try { this.renderer.compile(object, this.camera, this.scene); }
          finally { mat.side = THREE.DoubleSide; mat.needsUpdate = true; }
        });
      }
      this.renderer.compile(this.scene, this.camera);
      if (parallel) this.warmDeadline = performance.now() + 2500;
    } finally {
      this.renderer.setRenderTarget(target);
      for (const [obj, vis] of savedVis) obj.visible = vis;
    }
  }

  /** Incrementally paint a couple of finished covers during idle opening frames without causing frame drops. */
  stepPreload(budget = 2) {
    if (!this.loaded || this.disposed) return;
    this.spines?.stepWork(budget);
  }

  flushSpines() {
    if (!this.loaded || this.disposed) return;
    if (this.spines?.flushTexture(this.renderer, true)) {
      if (this.mediaTopSpine && !this.mediaTopSpine.userData.sharedAtlas) {
        this.paintTopSpine(this.lastCoverImage || getPersistentCover(this.mediaArchive?.coverUrl));
      }
      this.renderState.invalidate();
    }
  }

  setCollections(collections: RhineCollection[]) {
    this.spines?.clear();
    this.catalog.update(collections);
    if (this.loaded) this.spines?.preload(this.catalog, this.selectedRecord, 96);
    // The adapter immediately reselects by stable IDs. Leave the old artwork
    // intact until select() has cloned any cassette that is returning home.
  }

  setNowPlaying(media: RhineNowPlaying) {
    const previous = this.playbackMedia;
    const metadataChanged = !previous ||
      (["id", "listId", "title", "artist", "album", "coverUrl", "playing", "duration"] as const)
        .some(key => previous[key] !== media[key]);
    // Keep a snapshot: reactive callers may mutate their object in place.
    this.playbackMedia = media.title ? { ...media } : undefined;
    this.mediaProgressStamp = performance.now() / 1000;
    if (previous?.id !== this.playbackMedia?.id || previous?.title !== this.playbackMedia?.title) this.setSpineLyric("");
    if (metadataChanged) {
      this.mediaProgressPaint = -1;
      this.syncMediaDossier();
    } else if (!this.mediaFromLibrary && this.mediaArchive) {
      // Only the printed label tracks progress. Keep the artwork texture unchanged.
      this.mediaArchive.progress = media.progress;
    }
  }

  private syncMediaDossier() {
    const previousCover = this.mediaArchive?.coverUrl ?? "";
    const entry = this.catalog.records[this.selectedRecord];
    const active = this.catalog.collections[entry?.lane ?? 0];
    const libraryTrack = entry?.track;
    const matching = Boolean(libraryTrack && this.playbackMedia?.id === libraryTrack.id && this.playbackMedia?.listId === libraryTrack.listId);
    this.mediaPlaylist = active?.name ?? "";
    this.mediaQueueCount = active?.tracks.length ?? 0;
    this.mediaFromLibrary = !matching;
    this.mediaArchive = libraryTrack
        ? {
            id: libraryTrack.id,
            listId: libraryTrack.listId,
            title: libraryTrack.title,
            artist: libraryTrack.artist,
            album: libraryTrack.album || active?.name || "AUDIO",
            coverUrl: libraryTrack.coverUrl || (matching ? this.playbackMedia?.coverUrl ?? "" : ""),
            playing: matching && Boolean(this.playbackMedia?.playing),
            progress: matching ? this.playbackMedia?.progress ?? 0 : 0,
            duration: matching ? this.playbackMedia?.duration || libraryTrack.duration : libraryTrack.duration,
          }
        : undefined;
    const visible = Boolean(this.mediaArchive?.title);
    const detailFaceVisible =
      visible &&
      (this.targetDetail > 0 || this.detail > 0.04);
    if (this.mediaTopSpine) this.mediaTopSpine.visible = visible;

    const nextCover = this.mediaArchive?.coverUrl ?? "";
    if (this.mediaCover && (!visible || previousCover !== nextCover)) this.mediaCover.visible = false;
    const cachedThumb = getPersistentCover(nextCover);
    if (nextCover !== previousCover) {
      this.abortCover();
      this.lastCoverImage = undefined;
      this.coverFailed = "";
      this.coverAfter = performance.now() + 100;
    }
    // Paint top spine immediately via zero-upload SpineAtlas slot when available.
    this.paintTopSpine(this.lastCoverImage || cachedThumb);

    // Always show the printed info label on the selected cassette (browsing, detail,
    // and return alike); defer repaints only during high-speed gliding while the card sits flush.
    if (this.mediaLabel) {
      if (!visible) {
        this.mediaLabel.visible = false;
        this.labelDirty = false;
        this.lastLabelKey = "";
      } else if (this.isGliding) {
        this.mediaLabel.visible = false;
        this.labelDirty = true;
      } else {
        this.mediaLabel.visible = true;
        this.labelDirty = false;
        this.drawLabel(this.selectedRecord);
      }
    }

    // Keep the atlas visible until the new photo has decoded. Do not fetch every card during a fling.
    this.frontDecalsDirty = Boolean(visible && nextCover && !this.lastCoverImage &&
      this.coverFailed !== nextCover && !this.coverPending);
    if (detailFaceVisible && this.frontDecalsDirty) this.requestFocusCover();
    if (this.wantCover && detailFaceVisible && !nextCover && !this.mediaCover?.visible && this.mediaCoverCanvas) {
      this.paintMediaArtwork(undefined,false);
      if (this.mediaCover) this.mediaCover.visible = true;
    }
    this.renderState.invalidate();
  }

  private mediaProgressRatio() {
    const media = this.mediaArchive;
    if (!media || this.mediaFromLibrary || media.duration <= 0) return 0;
    const elapsed = media.playing
      ? Math.max(0, performance.now() / 1000 - this.mediaProgressStamp)
      : 0;
    return THREE.MathUtils.clamp(
      (media.progress + elapsed) / media.duration,
      0,
      1,
    );
  }

  private drawCoverCrop(
    context: CanvasRenderingContext2D,
    image: HTMLImageElement,
    x: number,
    y: number,
    width: number,
    height: number,
  ) {
    const sourceWidth = image.naturalWidth || image.width;
    const sourceHeight = image.naturalHeight || image.height;
    if (!sourceWidth || !sourceHeight) return;
    const targetRatio = width / height;
    const sourceRatio = sourceWidth / sourceHeight;
    let cropWidth = sourceWidth;
    let cropHeight = sourceHeight;
    let cropX = 0;
    let cropY = 0;
    if (sourceRatio > targetRatio) {
      cropWidth = sourceHeight * targetRatio;
      cropX = (sourceWidth - cropWidth) / 2;
    } else {
      cropHeight = sourceWidth / targetRatio;
      cropY = (sourceHeight - cropHeight) / 2;
    }
    context.drawImage(
      image,
      cropX,
      cropY,
      cropWidth,
      cropHeight,
      x,
      y,
      width,
      height,
    );
  }

  private paintTopSpine(image?: HTMLImageElement | HTMLCanvasElement) {
    if (!this.mediaTopSpineTexture || !this.mediaTopSpine) return;
    const media = this.mediaArchive;
    const visible = Boolean(media?.title);
    this.mediaTopSpine.visible = visible;
    if (!visible || !media) return;
    const mat = this.mediaTopSpine.material as THREE.MeshBasicMaterial;
    // Fast zero-upload path: reuse the already-uploaded SpineAtlas slot on the GPU!
    // Eliminates synchronous Canvas2D -> WebGL texSubImage2D + generateMipmap stalls while gliding/clicking.
    const slot = this.spines?.getUploadedSlot(media.id, media.coverUrl);
    mat.map = slot?.texture ?? this.mediaTopSpineTexture;
    setSpineSlot(this.mediaTopSpine.geometry, media.id, slot?.slot);
    this.mediaTopSpine.userData.sharedAtlas = Boolean(slot);
    if (slot) return;
    const ctx = this.mediaTopSpineCanvas.getContext("2d", {willReadFrequently: true})!;
    drawFallback(ctx, media.id, media.title, this.darkMode, image ?? getPersistentCover(media.coverUrl));
    this.mediaTopSpineTexture.needsUpdate = true;
  }

  private paintMediaArtwork(image?: HTMLImageElement, updateTop = true) {
    this.lastCoverImage = image;
    if (updateTop) this.paintTopSpine(image || getPersistentCover(this.mediaArchive?.coverUrl));
    if (!this.mediaCoverTexture) return;
    // CPU-backed dynamic canvases avoid GPU readback when Three uploads
    // the sRGB cover, printed label and the returning file's snapshot.
    const coverContext = this.mediaCoverCanvas.getContext("2d", {willReadFrequently: true})!;
    coverContext.setTransform(2,0,0,2,0,0);
    coverContext.imageSmoothingQuality = "high";
    coverContext.clearRect(0, 0, 512, 512);
    coverContext.fillStyle = "#171713";
    coverContext.fillRect(0, 0, 512, 512);
    if (image) this.drawCoverCrop(coverContext, image, 10, 10, 492, 492);
    else {
      coverContext.strokeStyle = "#b7ab98";
      coverContext.lineWidth = 5;
      coverContext.strokeRect(44, 44, 424, 424);
      coverContext.fillStyle = "#e8e2d7";
      coverContext.font = "600 76px sans-serif";
      coverContext.fillText("FL", 190, 270);
      coverContext.fillStyle = "#b7ab98";
      coverContext.font = "22px sans-serif";
      coverContext.fillText("AUDIO ARCHIVE", 150, 320);
    }
    coverContext.strokeStyle = "rgba(238,233,222,.92)";
    coverContext.lineWidth = 10;
    coverContext.strokeRect(6, 6, 500, 500);
    coverContext.fillStyle = "rgba(23,23,19,.78)";
    coverContext.fillRect(18, 438, 476, 56);
    coverContext.fillStyle = "#eee9de";
    coverContext.font = "20px sans-serif";
    coverContext.fillText("RHINE LAB / AUDIO", 32, 473, 440);

    this.mediaCoverTexture.needsUpdate = true;
  }

  private abortCover() {
    this.coverGeneration++;
    this.coverRequest?.removeAttribute?.("src");
    this.coverRequest = this.coverPending = undefined;
  }

  private requestFocusCover() {
    this.frontDecalsDirty = false;
    const url = this.mediaArchive?.coverUrl;
    if (!url || this.coverPending || this.coverFailed === url || this.lastCoverImage) return;
    this.coverPending = this.loadMediaCover(url);
  }

  private async loadMediaCover(url: string) {
    if (!this.mediaCover || !this.mediaCoverTexture || !url) return;
    const request = ++this.coverGeneration;
    const image = this.coverRequest = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.src = url;
    try {
      await image.decode();
      if (this.disposed || request !== this.coverGeneration || url !== this.mediaArchive?.coverUrl) return;
      this.spines?.supplyCover(this.mediaArchive.id, url, image);
      this.paintMediaArtwork(image, true);
      this.assemblyUpgrade?.(image);
      this.mediaCover.visible = true;
      this.renderState.invalidate();
    } catch {
      if (request === this.coverGeneration) this.coverFailed = url;
    } finally {
      if (request === this.coverGeneration) this.coverRequest = this.coverPending = undefined;
    }
  }

  private cloneDynamicDecals(group: THREE.Group, shellOnly = false) {
    const toRemove: THREE.Object3D[] = [];
    group.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || !object.userData.dynamicDecal)
        return;
      // Snapshot visible ink before the next selection can repaint it. The
      // square cover already travels with the shared atlas on a closed file.
      if (!object.visible || (shellOnly && !object.userData.topSpine && !object.userData.printedLabel)) {
        toRemove.push(object);
        return;
      }
      const source = object.material as THREE.MeshBasicMaterial;
      if (object.userData.topSpine) {
        // Snapshot all three quads before selecting another record.
        object.geometry = object.geometry.clone();
        object.userData.clonedGeometry = true;
        if (object.userData.sharedAtlas && source.map) {
          object.material = this.spineInk.material(source.map as THREE.CanvasTexture);
          return;
        }
      }
      const image = source.map?.image;
      if (image instanceof HTMLCanvasElement) {
        const halfRes = !object.userData.topSpine && (shellOnly || !object.userData.printedLabel);
        const canvas = document.createElement("canvas");
        canvas.width = halfRes ? Math.max(1, image.width >> 1) : image.width;
        canvas.height = halfRes ? Math.max(1, image.height >> 1) : image.height;
        canvas.getContext("2d", {willReadFrequently: halfRes})!.drawImage(image, 0, 0, canvas.width, canvas.height);
        const map = new THREE.CanvasTexture(canvas);
        map.colorSpace = THREE.SRGBColorSpace;
        map.generateMipmaps = !halfRes;
        map.minFilter = halfRes ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
        map.magFilter = THREE.LinearFilter;
        map.anisotropy = halfRes ? 4 : this.renderer.capabilities.getMaxAnisotropy();
        object.material = object.userData.topSpine ? this.spineInk.material(map) : new THREE.MeshBasicMaterial({
          map,
          toneMapped: false,
          transparent: true,
          depthWrite: false,
          polygonOffset: source.polygonOffset,
          polygonOffsetFactor: source.polygonOffsetFactor,
          polygonOffsetUnits: source.polygonOffsetUnits,
        });
      } else object.material = source.clone();
    });
    for (const obj of toRemove) obj.removeFromParent();
  }

  private addMediaAssemblyDecals(
    model: THREE.Group,
    meshes: THREE.Mesh[],
    textures: THREE.Texture[],
  ) {
    if (!this.mediaArchive?.title) return;
    // Keep a stable snapshot while inspecting. A late decode can upgrade only this song.
    const url = this.mediaArchive.coverUrl;
    if (!this.lastCoverImage) this.paintMediaArtwork(undefined, false);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1024;
    const ctx = canvas.getContext("2d")!;
    const thumb = !this.lastCoverImage && getPersistentCover(url);
    ctx.drawImage(thumb || this.mediaCoverCanvas, 0, 0, 1024, 1024);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    textures.push(texture);
    const mesh = new THREE.Mesh(createCoverGeometry(),new THREE.MeshBasicMaterial({
      map:texture, toneMapped:false, transparent:true, depthWrite:false,
    }));
    mesh.position.set(...COVER_POSITION);
    mesh.userData.assemblyPart = "cover";
    model.add(mesh);
    meshes.push(mesh);
    if (this.coverPending) {
      const request = this.coverGeneration;
      const upgrade = (image: HTMLImageElement) => {
        if (request !== this.coverGeneration || url !== this.mediaArchive?.coverUrl || !image) return;
        ctx.drawImage(this.mediaCoverCanvas, 0, 0);
        texture.needsUpdate = true;
      };
      this.assemblyUpgrade = upgrade;
      return () => { if (this.assemblyUpgrade === upgrade) this.assemblyUpgrade = undefined; };
    }
  }

  private assemblyUpgrade?: (image: HTMLImageElement) => void;
  private assemblyTemplate?: Promise<THREE.Group>;
  async createAssemblyModel() {
    this.assemblyTemplate ??= loadCachedGlb(
      publicAsset("assets/archive-assembly.glb"),
    )
      .then((gltf) => {
        gltf.scene.updateMatrixWorld(true);
        return gltf.scene;
      })
      .catch((error) => {
        this.assemblyTemplate = undefined;
        throw error;
      });
    this.requestFocusCover();
    const template = await this.assemblyTemplate;
    if (this.disposed) throw Error("Archive disposed");
    const model = new THREE.Group();
    const meshes: THREE.Mesh[] = [];
    template.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const name = (object.material as THREE.Material).name.replace(
        /\.\d+$/,
        "",
      );
      if (staticOptics.has(name) || object.userData.assemblyPart === "optical-lenses") return;
      const mesh = new THREE.Mesh(
        object.geometry.clone().applyMatrix4(object.matrixWorld),
        object.material,
      );
      mesh.userData.surface = name;
      mesh.userData.assemblyPart = object.userData.assemblyPart;
      model.add(mesh);
      meshes.push(mesh);
    });
    this.appearance.prepare(model);
    this.appearance.apply(model, 1);
    this.appearance.setClarity(model, this.modelClarity());
    this.appearance.setTheme(model, this.themeAmount);
    // The viewer has a separate WebGL context but follows the same file.
    const texture = new THREE.CanvasTexture(this.labelCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const textures = [texture];
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.99, 0.46),
      new THREE.MeshBasicMaterial({
        map: texture,
        toneMapped: false,
        transparent: true,
        depthWrite: false,
      }),
    );
    label.position.set(-1.36, 3.04, 0.255);
    label.userData.assemblyPart = "cover";
    label.userData.themeAmount = themeMaterial(
      label.material,
      "Printed_Canvas",
    );
    label.userData.themeAmount.value = this.themeAmount;
    const refreshLabel = () => {
      label.visible = Boolean(this.mediaArchive?.title);
      if (label.visible) {
        this.drawLabel(this.selectedRecord);
        texture.needsUpdate = true;
      }
    };
    refreshLabel();
    model.add(label);
    meshes.push(label);
    const releaseCover = this.wantCover ? this.addMediaAssemblyDecals(model, meshes, textures) : undefined;
    const mechanism = new CassetteMechanism();
    if(this.mechanism)mechanism.syncDrive(this.mechanism);
    model.add(mechanism.root,mechanism.lenses);
    return {
      model,
      mechanism,
      refreshLabel,
      setClarity: (value: number) => this.appearance.setClarity(model, value),
      updateMechanism: (
        dt: number,
        playing: boolean,
        bands: MusicBands,
        dark: number,
        reduced: boolean,
        accentHex?: string,
        optics=false,
        idle=true,
      ) =>
        mechanism.update(dt, {
          active: true,
          playing,
          clarity: 1,
          energy: bands.low,
          bands,
          dark,
          reduced,
          accentHex: accentHex || this.accentHex,
          optics,idle,
        }),
      dispose: () => {
        releaseCover?.();
        mechanism.root.add(mechanism.lenses);
        disposeThreeTree(mechanism.root);
        for (const mesh of meshes) {
          mesh.geometry.dispose();
          (mesh.material as THREE.Material).dispose();
        }
        textures.forEach((item) => item.dispose());
      },
    };
  }
  setMode(mode: "hidden" | "archive" | "detail") {
    this.cancelPointer();
    this.setHover(null);
    if (mode === "detail") this.decryption.enter(false);
    else this.decryption.leave();
    if (mode === "hidden") this.decryption.select();
    if (mode !== "archive") this.pendingPulse = null;
    this.looping = mode !== "hidden";
    if (!this.looping) {
      const canonical = this.catalog.fileLocation(this.selectedSlot);
      this.selectedCell = { lane: canonical.lane, row: canonical.row };
      this.coordinateOrigin = { lane: 0, row: 0 };
      for (const old of this.outgoing) {
        this.scene.remove(old.group);
        this.appearance.dispose(old.group);
      }
      this.outgoing = [];
    }
    this.lastInteraction = this.clock;
    this.targetReveal = mode === "hidden" ? 0 : 1;
    if(mode==="archive" && this.targetDetail && this.profile){
      this.filingPath=this.sectionTime===PROFILE_END;
      // Selection may still have been rising when the user opened it.
      if(this.filingPath)this.sectionStart=SHELF_LIFT;
    }
    if(mode!=="detail" || !this.targetDetail){
      if(mode==="hidden" || !this.profile){
        this.sectionTime=0;
        this.filingPath=false;
        this.sectionStart=this.lift.value;
      }
      this.shotSkipped=mode==="detail" && this.camera.aspect<1.28;
      this.studyPause=0;
      this.film?.release();
      this.mechanism?.resetShot();
    }
    this.targetDetail = mode === "detail" ? 1 : 0;
    this.dragging = false;
    if (mode !== "detail") {
      this.targetRotation = 0;
      // A docked profile stays aloft for the first half of its own orbit.
      // Its small drag angle can settle concurrently without a dead hold.
      if (this.rotation !== 0 && !this.filingPath) this.returnY = this.model.position.y;
    } else this.returnY = null;
  }
  setMotion(value: MotionPreferences) {
    if (
      (!value.pointerParallax || !value.dragMomentum) &&
      (this.motion.pointerParallax || this.motion.dragMomentum)
    )
      this.cancelPointer();
    if (!value.dragMomentum) {
      this.archiveMomentum = null;
      this.columnCamera.velocity = 0;
      this.rail.velocity = 0;
    }
    if (!value.pointerParallax) this.pointer.set(0, 0);
    if (!value.selectionWave) this.pulses = [];
    if (!value.idleWave) this.idleGain = 0;
    this.motion = { ...value };
    this.motionReduced = Object.values(value).every(v=>!v);
    if (!value.modelDecryption) {
      this.appearance.setClarity(this.model, this.modelClarity());
      for (const old of this.outgoing) {
        old.clarity = 0;
        this.appearance.setClarity(old.group, 0);
      }
    }
  }
  private get reduced() {
    return this.motionReduced;
  }
  private modelClarity() {
    // Disabling the reveal animation preserves the material state of each mode.
    return this.motion.modelDecryption
      ? this.decryption.clarity
      : this.targetDetail;
  }
  setQuality(value: RenderQuality | boolean) {
    const quality =
      typeof value === "boolean"
        ? normalizeQuality(undefined, value)
        : normalizeQuality(value);
    const key = JSON.stringify(quality);
    if (this.appliedQuality === key) return;
    this.appliedQuality = key;
    this.quality = quality;
    if (quality.aoSamples && quality.aoSamples !== this.aoKernelSize) {
      const old = this.ao;
      this.ao = new SharedDepthAO(
        this.scene,
        this.camera,
        1,
        1,
        quality.aoSamples,
        this.renderer.extensions.has('EXT_color_buffer_float'),
      );
      this.ao.kernelRadius = old.kernelRadius;
      this.ao.minDistance = old.minDistance;
      this.ao.maxDistance = old.maxDistance;
      const index = this.composer.passes.indexOf(old);
      this.composer.removePass(old);
      this.composer.insertPass(this.ao, index);
      old.dispose();
      this.aoKernelSize = quality.aoSamples;
    }
    this.ao.enabled = quality.aoSamples > 0;
    this.bokeh.enabled = quality.depthOfField > 0;
    this.applyAntialiasStyle();
    this.renderer.shadowMap.enabled = quality.shadows > 0;
    const size = Math.min(
      quality.shadows || 1024,
      this.renderer.capabilities.maxTextureSize,
    );
    if (this.light.shadow.mapSize.x !== size) {
      this.light.shadow.map?.dispose();
      this.light.shadow.map = null;
      this.light.shadow.mapSize.set(size, size);
    }
    this.light.shadow.needsUpdate = true;
    applyTextureQuality(this.scene, this.renderer, quality);
    this.resize();
  }
  private selectedPoint = new THREE.Vector3();
  private outgoingPoint = new THREE.Vector3();
  private cellPosition(cell: ArchiveCell) {
    return (cell === this.selectedCell ? this.selectedPoint : this.outgoingPoint).set(
      (cell.lane - 2) * COLUMN_SPACING,
      -4.6,
      (cell.row - 15.5) * ROW_SPACING,
    );
  }
  private rebaseCoordinates() {
    // Periodically reduce the logical coordinates while preserving every
    // relative position, spring velocity, ripple and idle phase.
    const shift = {
      lane:
        Math.abs(this.selectedCell.lane) > 2048
          ? Math.round((this.selectedCell.lane - 2) / this.catalog.laneCount) * this.catalog.laneCount
          : 0,
      // Collections have different row periods; shifting by one fixed period
      // would change the song in another column. Keep the logical row intact.
      row: 0,
    };
    if (!shift.lane && !shift.row) return;
    this.setHover(null);
    this.hoverLifts.clear();
    this.selectedCell.lane -= shift.lane;
    this.selectedCell.row -= shift.row;
    this.coordinateOrigin.lane += shift.lane;
    this.coordinateOrigin.row += shift.row;
    this.laneFocus.value -= shift.lane;
    this.shoulder.value -= shift.row;
    this.columnCamera.value -= shift.lane * COLUMN_SPACING;
    this.rail.value += shift.row * ROW_SPACING;
    for (const old of this.outgoing) {
      old.cell.lane -= shift.lane;
      old.cell.row -= shift.row;
    }
    for (const pulse of this.pulses) {
      pulse.lane -= shift.lane;
      pulse.row -= shift.row;
    }
    if (this.pendingPulse) {
      this.pendingPulse.lane -= shift.lane;
      this.pendingPulse.row -= shift.row;
    }
  }
  select(index: number, navigation?: ArchiveNavigation) {
    if (!this.navigatingDrag) this.cancelPointer();
    this.setHover(null);
    this.lastInteraction = this.clock;
    const next = this.catalog.fileLocation(index).slot;
    const canonical = this.catalog.fileLocation(index);
    const cell = this.looping
      ? selectionCell(index, this.selectedCell, navigation, this.catalog)
      : { lane: canonical.lane, row: canonical.row };
    const changed = !sameCell(cell, this.selectedCell);
    if(changed && !this.targetDetail){
      this.sectionTime=0;
      this.filingPath=false;
    }
    if(changed && this.targetDetail){
      this.studyPause=0;
      this.shotSkipped=true;
    }
    const glidingSelect = Boolean(
      this.navigatingDrag || this.dragTrack || this.archiveMomentum,
    );
    if (
      this.looping &&
      changed &&
      // Once docked the same pane carries the next record. An outgoing
      // duplicate here would drop through the lower edge of the dossier.
      !(this.profileActive && this.sectionPose.dock>.98) &&
      this.loaded &&
      this.lift.value > (glidingSelect ? 0.08 : 0.0001)
    ) {
      // Cap concurrent returning clones so rapid clicking never snowballs draw calls.
      while (this.outgoing.length >= 2) {
        const oldest = this.outgoing.shift()!;
        this.scene.remove(oldest.group);
        this.appearance.dispose(oldest.group);
      }
      const group = this.model.clone(true);
      const clonedMech = group.getObjectByName("cassette-mechanism");
      if (clonedMech) group.remove(clonedMech);
      const shellOnly = this.detail < 0.08;
      if (shellOnly) {
        for (let ci = group.children.length - 1; ci >= 0; ci--) {
          if (group.children[ci].userData.detailOnly) {
            group.remove(group.children[ci]);
          }
        }
      }
      this.cloneDynamicDecals(group, shellOnly);
      // Clone carries the selected label material by reference. Replace it
      // before installing appearance shaders, so theme hooks are not appended
      // to the original label a second time on every selection.
      this.appearance.prepare(group,this.resin);
      this.appearance.apply(group, ease(this.lift.value / (this.pv ? SHELF_LIFT : .4)));
      this.appearance.setClarity(group, this.modelClarity());
      this.scene.add(group);
      this.outgoing.push({
        group,
        slot: this.selectedSlot,
        cell: { ...this.selectedCell },
        lift: { ...this.lift },
        returnY: group.rotation.y !== 0 ? group.position.y : null,
        clarity: this.modelClarity(),
      });
      this.lift.value = 0;
      this.lift.velocity = 0;
    } else if (changed && glidingSelect) {
      // Handoff at flush height while gliding so the old and new cells never pop or drop by a step.
      this.lift.value = 0;
      this.lift.velocity = 0;
    }
    this.selectedSlot = next;
    this.selectedCell = cell;
    if (changed) {
      this.decryption.select();
      this.rotation = 0;
      this.returnY = null;
    }
    const returning = this.outgoing.findIndex((o) => sameCell(o.cell, cell));
    if (returning >= 0) {
      const o = this.outgoing[returning];
      this.lift = { ...o.lift };
      this.rotation = o.group.rotation.y;
      this.returnY = o.returnY;
      this.decryption.select(o.clarity);
      this.scene.remove(o.group);
      this.appearance.dispose(o.group);
      this.outgoing.splice(returning, 1);
    }
    if (glidingSelect) {
      this.pendingPulse = this.looping ? { ...cell } : null;
    } else if (this.deferSelectionPulse) {
      this.pendingPulse = this.looping ? { ...cell } : null;
    } else this.emitPulse(cell);
    this.targetRotation = 0;
    this.selectedRecord = index;
    this.syncMediaDossier();
    // A new selection resets the decryption controller. If the parent keeps
    // the close-up open, arm its original reveal again for the new cassette.
    if (this.targetDetail) this.decryption.enter(this.decryption.clarity > 0.999);
  }
  private emitPulse(cell: ArchiveCell) {
    this.pulses.push({ ...cell, time: this.clock });
    this.pulses = this.pulses.slice(-6);
  }
  private drawLabelMarkContained(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
  ) {
    const nw = this.labelMark.naturalWidth || w;
    const nh = this.labelMark.naturalHeight || h;
    if (!nw || !nh) return;
    const scale = Math.min(w / nw, h / nh);
    const dw = nw * scale;
    const dh = nh * scale;
    c.drawImage(this.labelMark, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  }
  private drawLabel(index: number) {
    this.selectedRecord = index;
    if (!this.labelTexture) return;
    const painted = Math.round(this.mediaProgressRatio() * 100);
    const media = this.mediaArchive;
    const labelKey = media?.title
      ? `${media.id}|${media.title}|${media.artist}|${media.album}|${this.mediaPlaylist}|${this.mediaQueueCount}|${Number(this.mediaFromLibrary)}|${Number(media.playing)}|${this.mediaFromLibrary ? 0 : painted}`
      : `empty|${this.mediaPlaylist}`;
    if (labelKey === this.lastLabelKey) return;
    this.lastLabelKey = labelKey;
    this.mediaProgressPaint = painted;
    const c = this.labelCanvas.getContext("2d", {willReadFrequently: true})!;
    c.fillStyle = "#e6e2d9";
    c.fillRect(0, 0, 1024, 440);
    c.fillStyle = "#171713";
    c.fillRect(12, 12, 1000, 6);
    c.fillRect(12, 419, 1000, 3);
    if (this.mediaArchive?.title) {
      const media = this.mediaArchive;
      c.font = "600 38px sans-serif";
      c.fillText("RHINE LAB / AUDIO ARCHIVE", 22, 68, 720);
      c.fillStyle = "#878476";
      c.font = "28px sans-serif";
      c.fillText(
        this.mediaFromLibrary
          ? "RECENT ARCHIVE"
          : media.playing
            ? "NOW PLAYING"
            : "PLAYBACK PAUSED",
        24,
        116,
      );
      c.fillStyle = "#171713";
      c.font = "600 68px sans-serif";
      c.fillText(media.title, 22, 210, 730);
      c.font = "36px sans-serif";
      c.fillText(media.artist || "UNKNOWN ARTIST", 24, 278, 730);
      c.fillStyle = "#878476";
      c.font = "27px sans-serif";
      c.fillText(media.album || "AUDIO", 24, 330, 730);
      c.font = "22px sans-serif";
      c.fillText(
        `ARCHIVE / ${this.mediaPlaylist || "AUDIO"}${this.mediaQueueCount ? ` · ${this.mediaQueueCount} FILES` : ""}`,
        24,
        368,
        730,
      );
      c.fillStyle = "#171713";
      c.fillRect(782, 32, 221, 39);
      c.fillStyle = "#eee9de";
      c.font = "24px sans-serif";
      c.fillText("A U D I O", 803, 61);
      c.fillStyle = "#171713";
      c.font = "600 52px sans-serif";
      c.fillText("MEDIA", 812, 142);
      this.drawLabelMarkContained(c, 810, 242, 170, 80);
      if (media.duration > 0 && !this.mediaFromLibrary) {
        const progress = this.mediaProgressRatio();
        c.fillStyle = "#9b7247";
        c.fillRect(12, 406, 1000 * progress, 13);
      }
      this.labelTexture.needsUpdate = true;
      this.renderState.invalidate();
      return;
    }
    c.font = "bold 81px sans-serif";
    c.fillText("RHINE LAB, LLC.", 22, 116);
    c.font = "32px sans-serif";
    c.fillStyle = "#878476";
    c.fillText(this.mediaPlaylist || "MUSIC LIBRARY", 25, 174, 720);
    c.fillStyle = "#171713";
    c.font = "bold 96px sans-serif";
    c.fillText("EMPTY", 22, 320);
    c.font = "32px sans-serif";
    c.fillText("暂无歌曲 · 请添加音乐", 25, 382, 720);
    c.fillRect(782, 32, 221, 39);
    c.fillStyle = "#eee9de";
    c.font = "24px sans-serif";
    c.fillText("R L / I S", 809, 61);
    c.fillStyle = "#171713";
    c.font = "bold 64px sans-serif";
    c.fillText("INFO", 830, 143);
    this.drawLabelMarkContained(c, 790, 242, 210, 98);
    this.labelTexture.needsUpdate = true;
  }
  private ensureInstanceCapacity(required: number) {
    if (required <= this.instanceCapacity) return;
    const capacity = Math.max(required, this.instanceCapacity * 2);
    const matrix = new THREE.InstancedBufferAttribute(
      new Float32Array(capacity * 16),
      16,
    ).setUsage(THREE.DynamicDrawUsage);
    matrix.array.set(this.instances[0].instanceMatrix.array);
    for (const inst of this.instances) {
      // Mesh disposal releases instanceMatrix only. Release the old shared
      // archiveTheme buffer while it is still attached to the geometry.
      inst.dispose();
      inst.geometry.dispose();
      inst.instanceMatrix = matrix;
    }
    const previousTheme = this.themeAttribute;
    this.themeAttribute = new THREE.InstancedBufferAttribute(
      new Float32Array(capacity),
      1,
    ).setUsage(THREE.DynamicDrawUsage);
    if (previousTheme) this.themeAttribute.array.set(previousTheme.array);
    for (const inst of this.instances)
      inst.geometry.setAttribute("archiveTheme", this.themeAttribute);
    this.matrixUpdates = new InstanceUpdates(matrix);
    this.themeUpdates = new InstanceUpdates(this.themeAttribute);
    this.instanceCapacity = capacity;
  }
  resize() {
    this.renderState.invalidate();
    const w = this.container.clientWidth,
      h = this.container.clientHeight;
    if (w <= 0 || h <= 0) return;
    const dimensions = resizeQuality(
      this.renderer,
      this.composer,
      this.container,
      this.quality,
    );
    if (!this.smaa.enabled) this.smaa.setSize(1, 1);
    this.ao.setSize(
      this.ao.enabled ? Math.max(1, Math.floor(dimensions.width * this.quality.aoResolution)) : 1,
      this.ao.enabled ? Math.max(1, Math.floor(dimensions.height * this.quality.aoResolution)) : 1,
    );
    if (!this.bokeh.enabled) this.bokeh.setSize(1, 1);
    this.ao.setSharing(
      this.bokeh.enabled &&
        this.bokeh.canShareDepth(this.ao) &&
        this.quality.aoResolution === 1,
    );
    this.container.dataset.renderQuality = JSON.stringify({
      ...JSON.parse(this.container.dataset.renderQuality!),
      aoSamples: this.ao.enabled ? this.aoKernelSize : 0,
      aoWidth: this.ao.width,
      aoHeight: this.ao.height,
      shadows: this.renderer.shadowMap.enabled
        ? this.light.shadow.mapSize.x
        : 0,
      depthOfField: this.bokeh.enabled ? this.quality.depthOfField : 0,
    });
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // The first pointer event may arrive after the host's return transform.
    this.cachedRect = null;
  }

  private canBrowse() {
    return (
      this.looping &&
      !this.targetDetail &&
      this.detail < 0.2 &&
      this.reveal >= 0.8 &&
      this.loaded &&
      !this.container.closest("[inert]")
    );
  }

  get isGliding() {
    return Boolean(
      this.dragTrack || this.archiveMomentum?.motion.phase === "coasting",
    );
  }

  private updateMediaDossier() {
    const media = this.mediaArchive;
    const visible = Boolean(media?.title);
    if (!visible || this.isGliding || this.mediaFromLibrary || !this.mediaLabel?.visible) return;
    const painted = Math.round(this.mediaProgressRatio() * 100);
    if (painted !== this.mediaProgressPaint) {
      this.mediaProgressPaint = painted;
      this.drawLabel(this.selectedRecord);
    }
  }
  private setHover(cell: ArchiveCell | null) {
    if (
      (!cell && !this.hoverCell) ||
      (cell && this.hoverCell && sameCell(cell, this.hoverCell))
    )
      return;
    this.hoverCell = cell ? { ...cell } : null;
    this.onHover?.(cell ? fileAtCell(cell, this.catalog) : null);
  }
  private pickCell(x: number, y: number) {
    if (!this.instances[0]) return null;
    if (this.boundsDirty || !this.instances[0].boundingSphere) {
      this.instances[0].computeBoundingSphere();
      this.boundsDirty = false;
    }
    const r = this.cachedRect ?? this.renderer.domElement.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    this.cursor.set(
      ((x - r.left) / r.width) * 2 - 1,
      (-(y - r.top) / r.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.cursor, this.camera);
    // Test only outer 748-tri shells (recursive=false) instead of recursing into 90,000 internal/gear triangles!
    const targets: THREE.Object3D[] = [this.instances[0]];
    if (this.modelShell) targets.push(this.modelShell);
    for (const o of this.outgoing) {
      const shell = o.group.children.find(
        (c) => c instanceof THREE.Mesh && c.userData.surface === "Frosted_Polymer",
      );
      if (shell) targets.push(shell);
    }
    const hit = this.raycaster.intersectObjects(targets, false)[0];
    if (!hit) return null;
    if (hit.instanceId !== undefined)
      return { ...this.drawnCells[hit.instanceId] };
    if (hit.object === this.modelShell) return { ...this.selectedCell };
    let object: THREE.Object3D | null = hit.object;
    while (object) {
      const copy = this.outgoing.find((o) => o.group === object);
      if (copy) return { ...copy.cell };
      object = object.parent;
    }
    return { ...this.selectedCell };
  }
  private trackCoordinate(axis: DragAxis, value: number) {
    return axis === "lane"
      ? value / COLUMN_SPACING + 2
      : (-value - 2.17) / ROW_SPACING + 15.5;
  }
  private dragProjection(): DragProjection {
    this.model.updateMatrixWorld(true);
    this.camera.updateMatrixWorld(true);
    const center = this.model.localToWorld(new THREE.Vector3(0, 1.85, 0));
    const rect = this.renderer.domElement.getBoundingClientRect();
    const project = (motion: THREE.Vector3) => {
      const from = center
        .clone()
        .addScaledVector(motion, -0.5)
        .project(this.camera);
      const to = center
        .clone()
        .addScaledVector(motion, 0.5)
        .project(this.camera);
      return {
        x: ((to.x - from.x) * rect.width) / 2,
        y: (-(to.y - from.y) * rect.height) / 2,
      };
    };
    // Positive navigation moves the array along -X for columns and -Z for rows.
    return {
      lane: project(new THREE.Vector3(-COLUMN_SPACING, 0, 0)),
      row: project(new THREE.Vector3(0, 0, -ROW_SPACING)),
    };
  }
  private trackPosition(axis: DragAxis, coordinate: number) {
    return axis === "lane"
      ? (coordinate - 2) * COLUMN_SPACING
      : -2.17 - (coordinate - 15.5) * ROW_SPACING;
  }
  private navigatePlane(coordinate: DragPosition) {
    const goal = {
      lane: Math.round(coordinate.lane),
      row: Math.round(coordinate.row),
    };
    if (sameCell(goal, this.selectedCell)) return;
    const from = { ...this.selectedCell };
    const steps = Math.min(
      64,
      Math.max(Math.abs(goal.lane - from.lane), Math.abs(goal.row - from.row)),
    );
    this.navigatingDrag = true;
    try {
      // Select physical cells along the travelled segment in one update per cell.
      // Column memory is updated by onSelect, but never pulls a held plane away.
      for (let i = 1; i <= steps; i++) {
        const cell = {
          lane: Math.round(from.lane + ((goal.lane - from.lane) * i) / steps),
          row: Math.round(from.row + ((goal.row - from.row) * i) / steps),
        };
        if (!sameCell(cell, this.selectedCell))
          this.onSelect?.(fileAtCell(cell, this.catalog), cell);
      }
    } finally {
      this.navigatingDrag = false;
    }
  }
  private stopMomentum() {
    if (this.archiveMomentum) {
      this.columnCamera.velocity = 0;
      this.rail.velocity = 0;
    }
    this.archiveMomentum = null;
  }
  private mouseFollow = false;
  private mouseDrag = false;
  private detailTilt = true;
  private detailPointer = new THREE.Vector2();
  private detailTiltPose = new THREE.Vector2();
  setDetailTilt(enabled: boolean) {
    if (this.detailTilt === enabled) return;
    this.detailTilt = enabled;
    if (!enabled) this.detailPointer.set(0, 0);
    this.invalidate();
  }
  setMouseOptions(follow: boolean, drag: boolean) {
    if (this.mouseFollow === follow && this.mouseDrag === drag) return;
    this.mouseFollow = follow;
    this.mouseDrag = drag;
    this.cancelPointer();
    this.pointer.set(0,0);
    if (!drag) this.targetRotation = 0;
    this.invalidate();
  }
  // Desktop icon clicks also reach Wallpaper Engine. Even with drag enabled,
  // selection requires movement; only buttons can extract a file.
  private bindPointer() {
    const canvas = this.renderer.domElement;
    let activePointer: number | null = null;
    let previousX = 0,
      startX = 0,
      startY = 0,
      moved = false;
    let browse = false,
      cancelled = false;
    let startTrack = { lane: 0, row: 0 };
    let wheelTotal = 0,
      wheelTime = 0;
    const pointers = new Set<number>();
    const hover = (e: PointerEvent) => {
      if (
        !this.mouseFollow ||
        e.pointerType !== "mouse" ||
        !this.canBrowse() ||
        this.archiveMomentum
      )
        return;
      const r = this.cachedRect ?? canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      this.cachedRect = r;
      this.pointer.set(
        (e.clientX - r.left) / r.width - 0.5,
        (e.clientY - r.top) / r.height - 0.5,
      );
      // Throttle hover raycasts for high-polling-rate (500-1000Hz) gaming mice to keep CPU idle.
      const now = performance.now();
      if (now - this.lastHoverPick < 28) return;
      this.lastHoverPick = now;
      const cell = this.pickCell(e.clientX, e.clientY);
      this.setHover(cell);
      canvas.style.cursor = this.mouseDrag ? "grab" : "default";
    };
    const reset = () => {
      const id = activePointer;
      activePointer = null;
      this.dragging = false;
      this.dragTrack = null;
      this.holdingArchive = false;
      browse = false;
      this.setHover(null);
      canvas.style.cursor = this.mouseDrag && this.canBrowse() ? "grab" : "default";
      if (id !== null && canvas.hasPointerCapture(id))
        canvas.releasePointerCapture(id);
    };
    this.cancelPointer = () => {
      cancelled = true;
      this.stopMomentum();
      pointers.clear();
      wheelTotal = 0;
      reset();
    };
    const moveArchive = (e: PointerEvent) => {
      const pending = !this.archiveDrag.active;
      for (const sample of e.getCoalescedEvents?.() ?? []) {
        this.archiveDrag.move(sample.clientX, sample.clientY, sample.timeStamp);
      }
      this.archiveDrag.move(e.clientX, e.clientY, e.timeStamp);
      moved ||= this.archiveDrag.moved;
      if (!this.archiveDrag.active) return;
      if (pending) {
        startTrack = { lane: this.columnCamera.value, row: this.rail.value };
      }
      this.setHover(null);
      this.lastInteraction = this.clock;
      canvas.style.cursor = "grabbing";
      this.dragTrack = {
        lane: startTrack.lane + this.archiveDrag.value.lane * COLUMN_SPACING,
        row: startTrack.row - this.archiveDrag.value.row * ROW_SPACING,
      };
      if (this.reduced || !this.motion.selectionTransition) {
        this.columnCamera.value = this.dragTrack.lane;
        this.rail.value = this.dragTrack.row;
        this.columnCamera.velocity = this.rail.velocity = 0;
        this.navigatePlane({
          lane: this.trackCoordinate("lane", this.columnCamera.value),
          row: this.trackCoordinate("row", this.rail.value),
        });
      }
    };
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        if (!this.mouseDrag) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        if (!this.canBrowse() && !this.canInspect) return;
        pointers.add(e.pointerId);
        if (pointers.size > 1) {
          cancelled = true;
          reset();
          return;
        }
        activePointer = e.pointerId;
        cancelled = false;
        moved = this.archiveMomentum !== null;
        startX = previousX = e.clientX;
        startY = e.clientY;
        browse = this.canBrowse();
        this.stopMomentum();
        if (browse) {
          this.columnCamera.velocity = 0;
          this.rail.velocity = 0;
        }
        this.holdingArchive = browse;
        this.dragging = !browse && this.canInspect;
        startTrack = { lane: this.columnCamera.value, row: this.rail.value };
        this.archiveDrag.start(
          e.clientX,
          e.clientY,
          this.dragProjection(),
          e.timeStamp,
        );
        this.setHover(null);
        canvas.setPointerCapture(e.pointerId);
      },
      { signal: this.inputEvents.signal },
    );
    canvas.addEventListener(
      "pointermove",
      (e) => {
        if (activePointer !== null && e.pointerId !== activePointer) return;
        if (activePointer === null) {
          hover(e);
          return;
        }
        if (cancelled) return;
        moved ||= Math.hypot(e.clientX - startX, e.clientY - startY) > 7;
        if (browse) {
          if (!this.canBrowse()) {
            this.cancelPointer();
            return;
          }
          moveArchive(e);
          return;
        }
        if (this.dragging && this.canInspect) {
          this.targetRotation = THREE.MathUtils.clamp(
            this.targetRotation + (e.clientX - previousX) * 0.0048,
            this.profile ? -.24 : -.92,
            this.profile ? .31 : .92,
          );
          previousX = e.clientX;
        }
      },
      { signal: this.inputEvents.signal },
    );
    canvas.addEventListener(
      "pointerup",
      (e) => {
        pointers.delete(e.pointerId);
        if (e.pointerId !== activePointer) return;
        if (!cancelled && browse && this.canBrowse()) {
          moveArchive(e);
          if (this.archiveDrag.active) {
            if (this.motion.dragMomentum) {
              this.archiveMomentum = {
                time: performance.now() / 1000,
                motion: new ArchivePlaneMomentum(
                  {
                    lane: this.trackCoordinate("lane", this.columnCamera.value),
                    row: this.trackCoordinate("row", this.rail.value),
                  },
                  this.archiveDrag.releaseVelocity(e.timeStamp, false),
                ),
              };
            }
          }
        }
        reset();
      },
      { signal: this.inputEvents.signal },
    );
    canvas.addEventListener(
      "pointercancel",
      (e) => {
        pointers.delete(e.pointerId);
        if (e.pointerId === activePointer) {
          cancelled = true;
          reset();
        }
      },
      { signal: this.inputEvents.signal },
    );
    canvas.addEventListener(
      "lostpointercapture",
      (e) => {
        pointers.delete(e.pointerId);
        if (e.pointerId === activePointer) {
          cancelled = true;
          reset();
        }
      },
      { signal: this.inputEvents.signal },
    );
    canvas.addEventListener(
      "pointerleave",
      () => {
        this.pointer.set(0, 0);
        this.setHover(null);
      },
      { signal: this.inputEvents.signal },
    );
    canvas.addEventListener(
      "wheel",
      (e) => {
        if (!this.mouseDrag) return;
        if (
          !this.canBrowse() ||
          activePointer !== null ||
          e.ctrlKey ||
          Math.abs(e.deltaX) > Math.abs(e.deltaY)
        )
          return;
        e.preventDefault();
        if (this.archiveMomentum) this.stopMomentum();
        const now = performance.now();
        const delta = THREE.MathUtils.clamp(
          e.deltaY *
            (e.deltaMode === 1
              ? 40
              : e.deltaMode === 2
                ? canvas.clientHeight
                : 1),
          -300,
          300,
        );
        if (now - wheelTime > 180 || Math.sign(delta) !== Math.sign(wheelTotal))
          wheelTotal = 0;
        wheelTime = now;
        wheelTotal += delta;
        const steps = Math.min(3, Math.floor(Math.abs(wheelTotal) / 100));
        if (!steps) return;
        const direction = Math.sign(wheelTotal);
        wheelTotal -= direction * steps * 100;
        this.navigatingDrag = true;
        try {
          for (let i = 0; i < steps; i++) this.onNavigate?.("row", direction);
        } finally {
          this.navigatingDrag = false;
        }
      },
      { ...{ passive: false }, signal: this.inputEvents.signal },
    );
    window.addEventListener("blur", () => {
      this.cancelPointer();
      this.detailPointer.set(0, 0);
    }, {
      signal: this.inputEvents.signal,
    });
    window.addEventListener(
      "pointermove",
      (e) => {
        if (!this.detailTilt || e.pointerType !== "mouse" || !this.profile) return;
        const w = Math.max(1, window.innerWidth);
        const h = Math.max(1, window.innerHeight);
        this.detailPointer.set(
          THREE.MathUtils.clamp((e.clientX / w) * 2 - 1, -1, 1),
          THREE.MathUtils.clamp((e.clientY / h) * 2 - 1, -1, 1),
        );
      },
      { passive: true, signal: this.inputEvents.signal },
    );
    document.addEventListener(
      "pointerleave",
      () => this.detailPointer.set(0, 0),
      { signal: this.inputEvents.signal },
    );
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) this.cancelPointer();
      },
      { signal: this.inputEvents.signal },
    );
    window.addEventListener("resize", () => this.cancelPointer(), {
      signal: this.inputEvents.signal,
    });
    // After multi-touch cancels capture, a finger can finish outside the canvas.
    window.addEventListener("pointerup", (e) => pointers.delete(e.pointerId), {
      signal: this.inputEvents.signal,
    });
    window.addEventListener(
      "pointercancel",
      (e) => pointers.delete(e.pointerId),
      { signal: this.inputEvents.signal },
    );
  }
  update(
    time: number,
    _cinematic?: unknown,
    spindle?: SpindleShot,
  ) {
    const elapsed = Math.max(0, time - this.last || 0.016);
    const dt = Math.min(elapsed, 0.05);
    this.last = time;
    this.clock = time;
    if (!this.loaded || this.contextLost) return;
    this.updateMediaDossier();
    this.themeClock += dt;
    this.theme.beginFrame();
    themeEnvironment(this.scene, this.renderer, this.themeAmount);
    const blend =
      1 - Math.exp(-dt * (this.motion.selectionTransition ? 2.8 : 35));
    const detailBlend =
      1 - Math.exp(-dt * (this.motion.detailTransition ? 2.8 : 35));
    this.reveal = THREE.MathUtils.lerp(this.reveal, this.targetReveal, blend);
    const detailRotationBlend =
      1 -
      Math.exp(
        -dt *
          (this.motion.detailTransition
            ? this.dragging
              ? 9.5
              : 4.2
            : 35),
      );
    this.rotation = this.targetDetail
      ? THREE.MathUtils.lerp(
          this.rotation,
          this.targetRotation,
          detailRotationBlend,
        )
      : returnStep(this.rotation, dt, !this.motion.detailTransition);
    if (!this.canBrowse()) {
      this.setHover(null);
      if (this.holdingArchive || this.archiveMomentum) this.cancelPointer();
    }
    if (
      this.looping &&
      !this.holdingArchive &&
      !this.archiveMomentum
    )
      this.rebaseCoordinates();
    const prevLaneTrack = this.columnCamera.value;
    const prevRowTrack = this.rail.value;
    const momentum = this.archiveMomentum;
    if (momentum) {
      momentum.motion.step(Math.min(Math.max(time - momentum.time, 0), 0.25));
      momentum.time = time;
      this.navigatePlane(momentum.motion.value);
      this.lastInteraction = time;
    }
    const hoverKey = this.hoverCell ? cellKey(this.hoverCell) : null;
    if (hoverKey && !this.hoverLifts.has(hoverKey))
      this.hoverLifts.set(hoverKey, 0);
    for (const [key, value] of this.hoverLifts) {
      const target = key === hoverKey ? 0.28 : 0;
      const next = !this.motion.selectionTransition
        ? target
        : THREE.MathUtils.lerp(value, target, 1 - Math.exp(-dt * 14));
      if (target === 0 && next < 0.0001) this.hoverLifts.delete(key);
      else this.hoverLifts.set(key, next);
    }
    const hoverLift = (cell: ArchiveCell) =>
      this.hoverLifts.size ? this.hoverLifts.get(cellKey(cell)) ?? 0 : 0;
    // A held or freely coasting plane owns both tracks; selection cannot pull it.
    if (!this.holdingArchive && !momentum) {
      const restChosen = this.cellPosition(this.selectedCell);
      damp(
        this.columnCamera,
        restChosen.x,
        this.motion.selectionTransition ? 3.7 : 35,
        dt,
      );
      damp(
        this.rail,
        -2.17 - restChosen.z,
        this.motion.selectionTransition ? 3.7 : 35,
        dt,
      );
    }
    if (momentum) {
      this.columnCamera.value = this.trackPosition(
        "lane",
        momentum.motion.lane.value,
      );
      this.rail.value = this.trackPosition("row", momentum.motion.row.value);
      this.columnCamera.velocity =
        momentum.motion.lane.velocity * COLUMN_SPACING;
      this.rail.velocity = -momentum.motion.row.velocity * ROW_SPACING;
      if (momentum.motion.phase === "idle") this.archiveMomentum = null;
    }
    if (this.dragTrack) {
      if (!this.reduced && this.motion.selectionTransition) {
        const dragFollow = 1 - Math.exp(-dt * 22);
        this.columnCamera.value = THREE.MathUtils.lerp(
          this.columnCamera.value,
          this.dragTrack.lane,
          dragFollow,
        );
        this.rail.value = THREE.MathUtils.lerp(
          this.rail.value,
          this.dragTrack.row,
          dragFollow,
        );
      } else {
        this.columnCamera.value = this.dragTrack.lane;
        this.rail.value = this.dragTrack.row;
      }
      this.columnCamera.velocity = this.rail.velocity = 0;
      this.navigatePlane({
        lane: this.trackCoordinate("lane", this.columnCamera.value),
        row: this.trackCoordinate("row", this.rail.value),
      });
    }
    // Resolve final selectedCell AFTER drag/momentum navigation so model and instanced visibility match in the exact same frame.
    const chosen = this.cellPosition(this.selectedCell);
    const selectedRow = this.selectedCell.row;
    const selectedLane = this.selectedCell.lane;
    const focusLane = this.trackCoordinate("lane", this.columnCamera.value);
    const focusRow = this.trackCoordinate("row", this.rail.value);
    const activeGlide = Boolean(
      this.dragTrack || (momentum && momentum.motion.phase === "coasting"),
    );
    const trackMoving = Boolean(this.dragTrack || momentum);
    damp(
      this.shoulder,
      trackMoving ? focusRow : selectedRow,
      this.motion.selectionTransition ? (trackMoving ? 14 : 5) : 35,
      dt,
    );
    damp(
      this.laneFocus,
      trackMoving ? focusLane : selectedLane,
      this.motion.selectionTransition ? (trackMoving ? 12 : 4) : 35,
      dt,
    );
    if (this.reduced) {
      this.glideMix = 0;
      this.glideVelocity.lane = 0;
      this.glideVelocity.row = 0;
    } else {
      this.glideMix = THREE.MathUtils.lerp(
        this.glideMix,
        activeGlide ? 1 : 0,
        1 - Math.exp(-dt * (activeGlide ? 10 : 4.8)),
      );
      if (!activeGlide && this.glideMix < 0.001) this.glideMix = 0;
      const rawLaneVel =
        trackMoving && dt > 1e-4
          ? THREE.MathUtils.clamp(
              (this.columnCamera.value - prevLaneTrack) / (COLUMN_SPACING * dt),
              -24,
              24,
            )
          : 0;
      const rawRowVel =
        trackMoving && dt > 1e-4
          ? THREE.MathUtils.clamp(
              -(this.rail.value - prevRowTrack) / (ROW_SPACING * dt),
              -24,
              24,
            )
          : 0;
      const velBlend = 1 - Math.exp(-dt * (trackMoving ? 10 : 6.5));
      this.glideVelocity.lane = THREE.MathUtils.lerp(
        this.glideVelocity.lane,
        rawLaneVel,
        velBlend,
      );
      this.glideVelocity.row = THREE.MathUtils.lerp(
        this.glideVelocity.row,
        rawRowVel,
        velBlend,
      );
      if (!trackMoving) {
        if (Math.abs(this.glideVelocity.lane) < 0.002)
          this.glideVelocity.lane = 0;
        if (Math.abs(this.glideVelocity.row) < 0.002)
          this.glideVelocity.row = 0;
      }
    }
    // Keep the illuminated set near the origin. Lateral navigation is a track
    // movement of the whole array, just like the existing front/back rail.
    const trackX = this.columnCamera.value;
    while (this.pulses.length && time - this.pulses[0].time >= 3.2) this.pulses.shift();
    const aligningCopy = this.outgoing.some((o) => o.returnY !== null);
    const idle =
      this.motion.idleWave &&
      this.targetReveal > 0 &&
      !this.targetDetail &&
      this.detail < 0.01 &&
      this.returnY === null &&
      !aligningCopy &&
      (!this.entranceWave || this.entranceWave.seconds > waveDuration - 1.15) &&
      time - this.lastInteraction > 0.55;
    this.idleGain = THREE.MathUtils.lerp(
      this.idleGain,
      idle && this.playfield.breathing
        ? this.idleAmount*(this.playfield.enabled ? 1-.68*this.playfield.bands.activity : 1)
        : 0,
      1 - Math.exp(-dt * (idle && this.idleAmount>0 ? 1.35 : 5.2)),
    );
    this.pulseGain = THREE.MathUtils.lerp(
      this.pulseGain,
      this.targetDetail || this.returnY !== null || aligningCopy || activeGlide
        ? 0
        : 1,
      1 - Math.exp(-dt * 10),
    );
    if (activeGlide && this.pulseGain < 0.02) this.pulses = [];
    const play = this.playfield;
    const activePlay = !this.targetDetail && play.enabled;
    // Keep preference and extraction transitions separate from beat motion.
    const rhythmBlend=1-Math.exp(-dt*14);
    this.rhythmRange+=(this.targetRange-this.rhythmRange)*rhythmBlend;
    this.rhythmGain+=((this.targetDetail?0:play.strength)-this.rhythmGain)*rhythmBlend;
    const rhythm = this.rhythm.update(
      activePlay && !this.reduced ? play.accents : this.silence,
      time,
      dt,
      this.rhythmStyle,
    );
    this.flatMix +=
      ((activePlay ? play.flatten : 0) - this.flatMix) *
      (this.reduced ? 1 : 1 - Math.exp(-dt * 4));
    this.subduedIndex.value = this.flatMix;
    const restingLift=this.pv ? SHELF_LIFT : .4;
    const indexDim = (_lift: number) => this.flatMix;
    const spectrumPoint = this.spectrumPoint;
    const screenX = (row: number, lane: number) => {
      spectrumPoint
        .set(
          (lane - 2) * COLUMN_SPACING - trackX,
          -4.6,
          (row - 15.5) * ROW_SPACING + this.rail.value,
        )
        .project(this.camera);
      return (spectrumPoint.x + 1) / 2;
    };
    if (this.entranceWave) {
      this.entranceWave.seconds += dt;
      if (this.entranceWave.seconds >= waveDuration) this.entranceWave = undefined;
    }
    const wave = this.entranceWave;
    const travel = wave ? waveTravel(wave.seconds) : 0;
    const hasPulses = this.motion.selectionWave && this.pulses.length > 0 && this.pulseGain > 0.001;
    const hasHover = this.hoverLifts.size > 0;
    const hasRhythm = play.enabled && !this.reduced && this.rhythmGain>.0001;
    const field = (row: number, lane: number, cachedScreenX?: number) => {
      const breathing =
        this.idleGain > 0.0001
          ? idleWave(
              row + this.coordinateOrigin.row,
              lane + this.coordinateOrigin.lane,
              time,
            ) * this.idleGain
          : 0;
      let pulseHeight = 0;
      if (hasPulses) {
        let ripple = 0;
        for (const p of this.pulses) {
          const distance = Math.hypot(row - p.row, (lane - p.lane) * 2.2);
          const age = time - p.time;
          ripple +=
            this.selectionPulse(distance, age) *
            (this.deferSelectionPulse ? rippleEnvelope(distance, age) : 1);
        }
        pulseHeight = THREE.MathUtils.clamp(ripple, -0.6, 0.6) * this.pulseGain;
      }
      const distance = row - this.shoulder.value + travel;
      const rawCol = columnStrength(lane, this.laneFocus.value);
      // Soften cross-lane crest contrast while gliding so sliding sideways flows like silk instead of popping lanes.
      const smoothCol =
        this.glideMix > 0.0001
          ? THREE.MathUtils.lerp(rawCol, 0.62 + 0.38 * rawCol, this.glideMix)
          : rawCol;
      const crestScale = 1 - 0.34 * this.glideMix;
      const crest=this.pv ? shelfHeight(distance,smoothCol) : settlingWave(distance,26.56)*smoothCol;
      return (
        crest * crestScale * (1 - this.flatMix) +
        breathing +
        pulseHeight +
        (wave ? arrivalWave(wave.seconds, row - wave.row + travel, lane - wave.lane) : 0) +
        (hasRhythm
          ? rhythmFalloff(distance,lane-this.laneFocus.value,this.rhythmRange)*rhythmDisplacement(
              distance,
              lane-this.laneFocus.value,
              time,
              play.bands,
              this.rhythmGain,
              rhythm,
              cachedScreenX ?? screenX(row, lane),
            )
          : 0)
      );
    };
    const selectedBase = chosen.y + field(selectedRow, selectedLane);
    const layout=profileFrame(this.container.clientWidth,this.container.clientHeight);
    const useRig=this.pv && this.preferProfile && layout.enabled;
    // The wide layout drives decryption with the profile timeline. Leaving
    // that timeline must not restart the scan and film over an open file.
    if (this.profile && this.targetDetail && !layout.enabled)
      this.finishDecryption();
    const profile=useRig && (!!this.targetDetail || this.sectionTime>0);
    const trackingFile=useRig && profile;
    if(profile){
      if(!this.profile && this.detail>.8)this.sectionTime=PROFILE_END;
      const rate=this.filingPath ? PROFILE_END/FILE_DURATION : 1;
      if(this.reduced || !this.motion.detailTransition)this.sectionTime=this.targetDetail*PROFILE_END;
      else if(this.targetDetail)this.sectionTime=Math.min(PROFILE_END,this.sectionTime+dt*(this.shotSkipped?12:rate));
      else if(this.returnY===null)this.sectionTime=Math.max(0,this.sectionTime-dt*(this.filingPath?rate:2.65));
      this.sectionPose=this.filingPath ? filingMotion(1-this.sectionTime/PROFILE_END) : profileMotion(this.sectionTime);
      if(this.sectionTime===PROFILE_END && this.targetDetail)this.filingPath=false;
    }else this.sectionTime=0;
    this.profile=profile;
    if(!profile)this.filingPath=false;
    const pose=this.sectionPose;
    const baseLift=this.sectionStart;
    if (trackingFile && this.returnY===null) {
      const old=this.lift.value;
      const height=this.filingPath ? INSPECTION_LIFT : INSPECTION_LIFT+.13*(1-pose.turn)-.18*pose.turn*(1-pose.dock);
      this.lift.value=THREE.MathUtils.lerp(baseLift,height,pose.rise);
      this.lift.velocity=dt>0 ? (this.lift.value-old)/dt : 0;
    } else if (this.returnY !== null && this.rotation !== 0) {
      this.lift.value = this.returnY - selectedBase;
      this.lift.velocity = 0;
    } else {
      this.returnY = null;
      damp(
        this.lift,
        this.targetDetail
          ? INSPECTION_LIFT
          : this.outgoing.some(
                (o) =>
                  o.returnY !== null &&
                  o.cell.lane === selectedLane &&
                  Math.abs(o.cell.row - selectedRow) < 5,
              )
            ? 0
            : restingLift *
                this.targetReveal *
                (1 - this.flatMix) *
                (1 - this.glideMix),
        !this.motion.detailTransition
          ? 35
          : activeGlide && !this.targetDetail
            ? 12
            : this.deferSelectionPulse &&
                !this.targetDetail &&
                this.lift.value < 0.4
              ? 7.6
              : 4.5,
        dt,
      );
    }
    const cameraTarget = this.targetDetail
      ? ease((this.lift.value - 0.8) / 2.4)
      : this.returnY !== null
        ? this.detail
        : ease((this.lift.value - restingLift) / (INSPECTION_LIFT - restingLift));
    this.detail = trackingFile ? pose.rise : THREE.MathUtils.lerp(
      this.detail,
      cameraTarget,
      detailBlend,
    );
    // Raise only the rendered file. Leave the rack springs and the
    // dossier clock intact so an interrupted shot can travel backwards.
    const detail = spindle ? Math.max(this.detail,spindle.rise) : this.detail;
    const panel=trackingFile ? pose.dock : 0;
    // Scale the complete assembly, including decals and fasteners. Restore
    // the original gap between parts continuously before opening the case.
    this.model.scale.z=THREE.MathUtils.lerp(SHEET_DEPTH_SCALE,1,trackingFile?pose.turn:ease(detail));
    // Keep the physical decryption timeline alive even when its model visuals
    // are disabled; the document mask uses the same timeline independently.
    this.decryption.update(
      dt,
      detail > 0.78 && this.lift.value > 3.3,
      !this.motion.modelDecryption,
      trackingFile && this.motion.modelDecryption ? pose.audit : undefined,
    );
    // At 37.72 s the diagonal contracts. Follow it round to a face-on view,
    // then leave a short clean hold before the music controls move in.
    const audit = this.decryption.frame.time;
    const inspection = this.pv && this.targetDetail;
    if(this.dragging || this.reduced)this.shotSkipped=true;
    const clearNow = !this.motion.modelDecryption || !this.pv;
    const turn = trackingFile ? pose.turn : clearNow ? 1 : ease((audit-37.65)/1.77);
    this.studyTurn += ((this.targetDetail ? turn : 0)-this.studyTurn) *
      (this.reduced ? 1 : 1-Math.exp(-dt*8));
    this.studyPause = inspection && audit>=39.51 ? this.studyPause+dt : 0;
    const filmActive=!profile && inspection && !clearNow && !this.shotSkipped;
    const cue=filmActive && this.studyPause>.76 && this.studyPause<shotEnd
      ? opticalCue(this.studyPause) : undefined;
    const readout = profile ? pose.readout : clearNow || (inspection && this.shotSkipped) ? 1 : inspection
      ? ease((this.studyPause-(filmActive?shotEnd:.24))/.68) : this.studyReadout;
    this.studyReadout += (readout-this.studyReadout)*(this.reduced || trackingFile ? 1 : 1-Math.exp(-dt*10));
    if(!this.targetDetail && this.detail<.001)this.studyReadout=0;
    // Let the shell clear under the smoked surface before withdrawing it.
    // The dossier's amber height scan belongs to decryption, not this dolly.
    const effectiveClarity = spindle ? Math.max(this.modelClarity(),spindle.unseal) : this.modelClarity();
    this.appearance.apply(this.model, ease(this.lift.value / restingLift), detail);
    if (this.labelDirty && !activeGlide) {
      this.labelDirty = false;
      if (this.mediaLabel && this.mediaArchive?.title) {
        this.mediaLabel.visible = true;
        this.drawLabel(this.selectedRecord);
      }
    }
    if (this.frontDecalsDirty && !activeGlide &&
        (this.targetDetail > 0 || launchCurves || performance.now() >= this.coverAfter)) {
      this.requestFocusCover();
    }
    this.appearance.setClarity(this.model, effectiveClarity);
    if(this.modelShell){
      const diffuser=trackingFile?pose.diffuser:panel;
      this.modelShell.userData.profile.value=spindle
        ? Math.max(diffuser,spindle.rise*this.themeAmount)*(1-spindle.clear) : diffuser;
      this.modelShell.userData.inspectionFrost.value=trackingFile?detail*(1-panel):0;
    }
    if(this.mediaLabel)(this.mediaLabel.material as THREE.Material).opacity*=1-panel;
    const fade=this.reduced ? 1 : 1-Math.exp(-dt*8);
    const printTarget=this.pv ? this.wantPrint*(1-panel) : 1;
    const coverTarget=this.pv ? this.wantCover*(1-panel) : 1;
    this.printLevel+=(printTarget-this.printLevel)*fade;
    if(Math.abs(this.printLevel-printTarget)<.001)this.printLevel=printTarget;
    this.spineInk.visibility.value=this.printLevel;
    const art=this.spineInk.coverVisibility;
    art.value+=(coverTarget-art.value)*fade;
    if(Math.abs(art.value-coverTarget)<.001)art.value=coverTarget;
    if(this.mediaCover)(this.mediaCover.material as THREE.Material).opacity=art.value*(1-panel);
    const showInterior = Boolean(this.targetDetail > 0 || detail > 0.03);
    for (const child of this.model.children) {
      // The projected dossier already carries its own print, including
      // when the system supplies only a small thumbnail.
      if (child.userData.detailOnly) child.visible = showInterior &&
        child.userData.surface !== "Printed_Label";
    }
    const mechActive = detail > 0.06 || this.targetDetail > 0;
    const mechEnergy = Math.min(
      1,
      this.playfield.bands.low * 0.72 + this.playfield.bands.mid * 0.45,
    );
    if (this.mechanism) {
      this.mechanism.root.visible = detail > 0.04 || this.targetDetail > 0;
      if (this.mechanism.root.visible) {
        if(spindle?.mechanism)this.mechanism.syncDrive(spindle.mechanism);
        this.mechanism.update(spindle?.mechanism ? 0 : dt, {
          active: mechActive,
          playing: Boolean(this.playbackMedia?.playing),
          clarity: effectiveClarity,
          energy: mechEnergy,
          bands: this.playfield.bands,
          dark: this.themeAmount,
          reduced: this.reduced,
          accentHex: this.accentHex,
        });
      }
    }
    // Reference 26.92–27.76: the array travels horizontally into a white field.
    const entry = this.reveal;
    const entryZ = -28 * (1 - entry) + travel * ROW_SPACING;
    const tiltX = !this.reduced
      ? Math.tanh(this.glideVelocity.row * 0.08) * 0.045 * (1 - detail)
      : 0;
    const tiltZ = !this.reduced
      ? Math.tanh(-this.glideVelocity.lane * 0.1) * 0.026 * (1 - detail)
      : 0;
    for (let i = this.outgoing.length - 1; i >= 0; i--) {
      const o = this.outgoing[i];
      const p = this.cellPosition(o.cell);
      const baseY = p.y + field(o.cell.row, o.cell.lane);
      o.group.rotation.y = returnStep(
        o.group.rotation.y,
        dt,
        !this.motion.detailTransition,
      );
      if (o.returnY !== null) {
        o.lift.value = o.returnY - baseY;
        o.lift.velocity = 0;
        if (o.group.rotation.y === 0) o.returnY = null;
      } else damp(o.lift, 0, this.motion.detailTransition ? 4.5 : 35, dt);
      o.group.position.set(
        p.x - trackX,
        baseY + o.lift.value + hoverLift(o.cell),
        p.z + entryZ + this.rail.value,
      );
      o.group.scale.z=THREE.MathUtils.lerp(SHEET_DEPTH_SCALE,1,ease((o.lift.value-SHELF_LIFT)/2.6));
      const quality = ease(o.lift.value / restingLift);
      this.appearance.apply(o.group, quality, detail);
      this.appearance.setTheme(
        o.group,
        this.theme.sample(o.cell, this.themeClock),
        indexDim(o.lift.value),
      );
      o.clarity = this.motion.modelDecryption
        ? o.clarity * Math.exp(-dt * 9)
        : 0;
      this.appearance.setClarity(o.group, o.clarity);
      const { row, lane } = o.cell;
      o.group.rotation.x =
        ((field(row + 0.5, lane) - field(row - 0.5, lane)) *
          0.024 *
          (1 - detail) +
          tiltX) *
        (1 - quality);
      o.group.rotation.z = tiltZ * (1 - quality);
      if (o.lift.value < 0.0001 && Math.abs(o.group.rotation.y) < 0.0001) {
        this.scene.remove(o.group);
        this.appearance.dispose(o.group);
        this.outgoing.splice(i, 1);
      }
    }
    if (
      this.pendingPulse &&
      !this.targetDetail &&
      this.targetReveal &&
      !activeGlide
    ) {
      const selectedY = selectedBase + this.lift.value;
      const oldCardsLower = this.outgoing.every(
        (old) =>
          old.cell.lane !== selectedLane ||
          Math.abs(old.cell.row - selectedRow) > 4 ||
          old.group.position.y + 0.015 < selectedY,
      );
      // The new file causes the wave: finish most of its rise and let nearby
      // outgoing files get below it before starting the outward pulse.
      if (this.lift.value >= 0.35 && this.returnY === null && oldCardsLower) {
        if (this.motion.selectionWave) this.emitPulse(this.pendingPulse);
        this.pendingPulse = null;
      }
    }
    this.appearance.setTheme(
      this.model,
      this.theme.sample(this.selectedCell, this.themeClock),
      indexDim(this.lift.value),
    );
    this.model.position.set(
      chosen.x - trackX,
      chosen.y +
        field(selectedRow, selectedLane) +
        this.lift.value +
        hoverLift(this.selectedCell),
      chosen.z + entryZ + this.rail.value,
    );
    // Selection changes by whole cells and each new file starts flush.
    // Track the continuous crest instead. Keep the height map on the actual
    // cell lattice so the same neighbours still occlude the moving source.
    const source=this.slotSource.copy(this.model.position);
    let slotLift=this.lift.value;
    if (detail<1 || trackingFile) {
      // The moving lamp meets the wave before it reaches the raised
      // file. Cancel the camera rail displacement once, in row units.
      const row=this.shoulder.value-travel, lane=this.laneFocus.value;
      // A small lead allows the glint to sweep across the moving ridge.
      const lead=wave ? 3.2*Math.sin(Math.PI*travel/waveDistance) : 0;
      const crestLift=restingLift*this.reveal*(1-this.flatMix);
      source.set(
        (lane-2)*COLUMN_SPACING-trackX,
        chosen.y+field(row,lane)+crestLift,
        (row+lead-15.5)*ROW_SPACING+entryZ+this.rail.value,
      ).lerp(this.model.position,trackingFile ? 0 : detail);
      slotLift=THREE.MathUtils.lerp(crestLift,this.lift.value,detail);
    }
    const aperture=ease((slotLift-.04)/(this.pv ? restingLift-.04 : .64));
    // Extraction only changes elevation. Reframing belongs to the camera.
    const selectedTiltWeight = 1 - ease(this.lift.value / restingLift);
    const wantTiltX = this.detailTilt && !this.reduced && panel > 0.01 ? this.detailPointer.x : 0;
    const wantTiltY = this.detailTilt && !this.reduced && panel > 0.01 ? this.detailPointer.y : 0;
    const tiltBlend = 1 - Math.exp(-Math.min(dt, 0.05) * 6.5);
    this.detailTiltPose.x += (wantTiltX - this.detailTiltPose.x) * tiltBlend;
    this.detailTiltPose.y += (wantTiltY - this.detailTiltPose.y) * tiltBlend;
    if (Math.abs(this.detailTiltPose.x) < 1e-4 && wantTiltX === 0) this.detailTiltPose.x = 0;
    if (Math.abs(this.detailTiltPose.y) < 1e-4 && wantTiltY === 0) this.detailTiltPose.y = 0;
    const profileYaw = this.detailTiltPose.x * 0.145 * panel;
    const profilePitch = this.detailTiltPose.y * 0.032 * panel;
    if (profilePitch !== 0) {
      // Pivot subtle pitch around the card's vertical centre (y = 1.85) so it never drifts up/down.
      this.model.position.y += 1.85 * (1 - Math.cos(profilePitch));
      this.model.position.z -= 1.85 * Math.sin(profilePitch);
    }
    this.model.rotation.set(
      (field(selectedRow + 0.5, selectedLane) -
        field(selectedRow - 0.5, selectedLane)) *
        0.024 *
        (1 - detail) *
        selectedTiltWeight +
        tiltX * selectedTiltWeight +
        profilePitch,
      this.rotation + profileYaw,
      tiltZ * selectedTiltWeight,
    );
    if(spindle){
      this.model.position.y+=(INSPECTION_LIFT-this.lift.value)*spindle.rise;
      this.model.rotation.set(this.model.rotation.x*(1-spindle.face),
        this.model.rotation.y*(1-spindle.face),this.model.rotation.z*(1-spindle.face));
    }
    // Measured from frame 787: X edge (382,-204), adjacent row (78,38).
    // Follow the moving crest from a more lateral viewpoint. Fade both
    // offsets to zero with a flat tangent before the last card stops.
    const tracking = wave ? (1-ease((wave.seconds-.45)/2.65))*(1-detail) : 0;
    // Match both the long edge and the step between rows at the resting
    // position. The tracking shot blends this same pose exactly once.
    const shelfView=this.pv ? (trackingFile ? 1 : 1-detail) : 0;
    const yaw = THREE.MathUtils.degToRad(59 + tracking*22 + (shelfCamera.yaw-59)*shelfView);
    const elevation = THREE.MathUtils.degToRad(
      19 + tracking*1.25 + (shelfCamera.elevation-19)*shelfView,
    );
    const span = THREE.MathUtils.lerp(7.33,shelfCamera.span,shelfView);
    let distance = THREE.MathUtils.lerp(
      this.pv ? shelfCamera.distance : 140,
      trackingFile ? pose.distance : 72,
      trackingFile ? pose.follow : detail,
    );
    const cameraAim = this.aimPoint.set(
      THREE.MathUtils.lerp(-1.091,shelfCamera.x,shelfView),
      (this.pv ? .36 : -.045)+(shelfCamera.y-.36)*shelfView,
      THREE.MathUtils.lerp(2.48, shelfCamera.z, shelfView),
    );
    const viewDirection = this.viewRay.set(
      -Math.sin(yaw) * Math.cos(elevation),
      Math.sin(elevation),
      Math.cos(yaw) * Math.cos(elevation),
    );
    const front = trackingFile ? pose.turn : this.studyTurn;
    const side = this.pv ? 1-front : 0;
    this.detailDirection.set(-.722*side-.012*front, .334*side+.009*front, .631*side+front).normalize();
    // Orbit from the left corner to face-on before the right-hand dolly.
    if(trackingFile){
      const angle=THREE.MathUtils.degToRad(-53.9*(1-front));
      const pitch=THREE.MathUtils.degToRad(pose.pitch);
      this.detailDirection.set(Math.sin(angle)*Math.cos(pitch),Math.sin(pitch),Math.cos(angle)*Math.cos(pitch));
    }
    if(panel)this.detailDirection.lerp(this.viewRayProfile,panel).normalize();
    viewDirection.lerp(this.detailDirection, trackingFile?pose.follow:detail).normalize();
    const framing = archiveFraming(
      this.container.clientWidth,
      this.container.clientHeight,
      span,
      detail,
      this.container.closest<HTMLElement>("[data-layout]")?.dataset.layout ===
        "compact",
    );
    {
      const right = this.viewRight.crossVectors(this.worldUp,viewDirection).normalize();
      const up = this.viewUp.crossVectors(viewDirection,right).normalize();
      const width = Math.max(1, this.container.clientWidth),
        height = Math.max(1, this.container.clientHeight);
      if (this.pv && !framing.portrait) {
        framing.span += detail*(.76*(1-this.studyTurn)+.2*this.studyTurn);
        if(cue)framing.span=THREE.MathUtils.lerp(framing.span,2.72*Math.max(1,1.65/this.camera.aspect),cue.push);
      }
      if(trackingFile){
        const aspectScale=Math.max(1,(16/9)/this.camera.aspect);
        framing.span=THREE.MathUtils.lerp(span,pose.span,pose.follow)*aspectScale;
        // Offset the shelf aim by the actual vertical travel BEFORE blending
        // the two framings. Otherwise the raised edge outruns the lens.
        cameraAim.y+=this.lift.value-baseLift;
      }
      if(panel)framing.span=THREE.MathUtils.lerp(framing.span,layout.span,panel);
      const pixelScale = Math.max(1e-4, height / framing.span);
      if (framing.portrait) {
        // Keep the preview camera independent of the live lift, wave and rail.
        // Following model.position here would visually cancel those motions.
        const previewAim = this.detailPoint.set(
          0,
          -4.6 + settlingWave(0, 26.56) + 0.4 + 1.85,
          -2.17,
        );
        previewAim.addScaledVector(
          up,
          ((framing.previewY - 0.5) * height) / pixelScale,
        );
        cameraAim.copy(previewAim);
      }
      const detailAim = this.detailPoint.copy(this.model.position);
      detailAim.y += 1.85;
      const framingHold = this.pv && !framing.portrait ? 1-this.studyReadout : 0;
      const center = THREE.MathUtils.lerp(.345,.489,this.studyTurn);
      const fileX = THREE.MathUtils.lerp(framing.detailX,center,framingHold);
      const aimX = THREE.MathUtils.lerp(trackingFile?pose.x:fileX,layout.x+this.profileSlide,panel);
      const plateY=THREE.MathUtils.lerp(.548,.607,this.studyTurn);
      const filmY=THREE.MathUtils.lerp(plateY,.546,cue?.push??0);
      const aimY = THREE.MathUtils.lerp(trackingFile?pose.y:THREE.MathUtils.lerp(framing.detailY,filmY,framingHold),layout.y,panel);
      detailAim.addScaledVector(
        right,
        ((0.5 - aimX) * width) / pixelScale,
      );
      detailAim.addScaledVector(
        up,
        ((aimY - 0.5) * height) / pixelScale,
      );
      cameraAim.lerp(detailAim, trackingFile?pose.follow:this.detail);
    }
    if(spindle){
      const {face,follow}=spindle;
      const center=this.detailPoint.copy(this.model.position);
      center.y+=1.85+spindle.aimY;
      if(!trackingFile)cameraAim.y+=(INSPECTION_LIFT-this.lift.value)*spindle.rise*(1-this.detail);
      cameraAim.lerp(center,follow);
      viewDirection.lerp(this.detailDirection.set(0,0,1),face).normalize();
      framing.span=THREE.MathUtils.lerp(framing.span,spindle.span,follow);
      distance=1/THREE.MathUtils.lerp(1/distance,1/spindle.distance,face);
    }
    const cameraPosition = this.eyePoint.copy(cameraAim)
      .addScaledVector(viewDirection, distance);
    if (this.motion.pointerParallax && !this.uiOnlyParallax && !profile && !spindle) {
      cameraPosition.x += this.pointer.x * 0.12;
      cameraPosition.y -= this.pointer.y * 0.12;
    }
    const cameraTransition =
      this.targetDetail || this.detail > 0.01
        ? this.motion.detailTransition
        : this.motion.selectionTransition;
    const cameraBlend = this.snapCamera || trackingFile || spindle
      ? 1
      : cameraTransition
        ? 1 - Math.exp(-dt * 5)
        : 1;
    this.snapCamera = false;
    const previousSpan=2*this.camera.position.distanceTo(this.cameraAim)*Math.tan(THREE.MathUtils.degToRad(this.camera.fov*.5));
    const prevCamX = this.camera.position.x,
      prevCamY = this.camera.position.y,
      prevCamZ = this.camera.position.z;
    this.camera.position.lerp(cameraPosition, cameraBlend);
    this.cameraAim.lerp(cameraAim, cameraBlend);
    this.camera.lookAt(this.cameraAim);
    if(spindle?.bank)this.camera.rotateZ(-spindle.bank);
    const cameraMoving =
      (this.camera.position.x - prevCamX) ** 2 +
        (this.camera.position.y - prevCamY) ** 2 +
        (this.camera.position.z - prevCamZ) ** 2 >
        1e-6 ||
      Math.abs(this.columnCamera.velocity) > 0.02 ||
      Math.abs(this.rail.velocity) > 0.02;
    const liftMoving =
      Math.abs(this.lift.velocity) > 0.02 || this.outgoing.length > 0;
    const activeSpan = framing.span;
    this.camera.fov = THREE.MathUtils.lerp(
      this.camera.fov,
      THREE.MathUtils.radToDeg(2 * Math.atan(activeSpan / (2 * distance))),
      cameraBlend,
    );
    const fog = this.scene.fog as THREE.Fog;
    // The camera position is damped after its target distance changes. Anchor
    // fog to the rendered camera, or entry puts the array behind the far plane
    // until the camera catches up (a brief white wash that exit never showed).
    const renderedDistance = this.camera.position.distanceTo(this.cameraAim);
    // Match the span to the moving eye, not its future location: damping a
    // long dolly and its focal length separately makes the plate pulsate.
    if(profile && renderedDistance>0){
      const visibleSpan=THREE.MathUtils.lerp(previousSpan,activeSpan,cameraBlend);
      this.camera.fov=THREE.MathUtils.radToDeg(2*Math.atan(visibleSpan/(2*renderedDistance)));
    }
    const fogTheme = this.themeAmount;
    // The surrounding files remain on the illuminated shelf while
    // the extracted case changes from frosted to clear.
    // The camera sees the tops of both adjacent columns during extraction.
    const rackShoulder=trackingFile ? detail*(1-pose.turn) : 0;
    // Keep the shelf below the exposed reel during the playback close-up.
    const rackDrop=3*panel+(spindle?.rackDrop??0);
    const rackView=trackingFile?detail*(.18+.82*panel):this.detail;
    const shelfHaze=this.pv ? (1-fogTheme)*(1-detail) : 0;
    const inspectionHaze=trackingFile ? detail*(1-panel)*(1-fogTheme) : 0;
    // Once the camera dips below the shelf horizon, the fogged floor
    // must meet the background without leaving a dark horizontal seam.
    if(shelfHaze)fog.color.lerp(this.shelfFog,shelfHaze*.68);
    if(panel>0 || spindle)fog.color.lerp(this.scene.background as THREE.Color,Math.max(panel,spindle?.rise??0));
    fog.near =
      renderedDistance + THREE.MathUtils.lerp(2 - 3 * fogTheme, -.4, detail)-.23*shelfHaze+.55*inspectionHaze;
    fog.far =
      renderedDistance + THREE.MathUtils.lerp(13.2 - 2.4 * fogTheme, 6.9, detail)-3.47*shelfHaze+(8.5-6.3*pose.turn)*inspectionHaze;

    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    const strip=(trackingFile?pose.strip:panel)*(spindle?.paper??1);
    const themeActive = this.theme.active(this.themeClock);
    const themeRippleActive = themeActive && !this.reduced;
    const stripSweep = themeActive ? this.theme.progress(this.themeClock) : 1;
    this.sectionStrip.update(this.camera,strip,this.darkMode?1:0,this.reduced ? 0 : Math.min(elapsed,.15),this.theme.startBackground,stripSweep);
    // Build and compact the instance set only after the actual damped camera
    // is final for this frame. Picking uses the same packed index-to-cell map.
    const fixed = !this.looping;
    this.cells = fixed
      ? this.fixedCells
      : this.visibility.update(
          this.camera,
          fog.far,
          trackX,
          entryZ + this.rail.value,
          false,
        );
    // At most two returning cards. Compare their coordinates directly without
    // constructing a string key for every visible instance on every frame.
    const returningA = this.outgoing[0]?.cell, returningB = this.outgoing[1]?.cell;
    this.drawnCells.length = 0;
    this.drawCoverage.update(this.camera);
    this.shadowCoverage?.begin();
    this.matrixUpdates ??= new InstanceUpdates(
      this.instances[0].instanceMatrix,
    );
    if (this.themeAttribute)
      this.themeUpdates ??= new InstanceUpdates(this.themeAttribute);
    this.films?.begin(this.cells.length);
    // Unfolded cases have a separate interior. Keep their optical layer in
    // the case for decryption, and transfer it back as it crosses the shelf.
    const onShelf=(file:THREE.Group)=>detail<.32 && Math.abs(file.rotation.y)<.001;
    this.films?.setStacked(this.model,onShelf(this.model),detail>.8);
    for(const o of this.outgoing)this.films?.setStacked(o.group,onShelf(o.group),detail>.8);
    for (const cell of this.cells) {
      const { row, lane } = cell;
      const file=lane===selectedLane && row===selectedRow ? this.model :
        returningA && sameCell(cell,returningA) ? this.outgoing[0].group :
        returningB && sameCell(cell,returningB) ? this.outgoing[1].group : null;
      if(file){
        if(this.films && onShelf(file)){
          file.updateMatrix();
          this.films.add(file.matrix,this.theme.sample(cell,this.themeClock));
        }
        continue;
      }
      const x = (lane - 2) * COLUMN_SPACING - trackX;
      const sx = hasRhythm ? screenX(row, lane) : 0;
      const waveRipple = themeRippleActive
        ? this.theme.ripple(cell, this.themeClock) * (1 - detail)
        : 0;
      const y =
        -4.6 +
        field(row, lane, sx) +
        (hasHover ? hoverLift(cell) : 0) -
        rackDrop +
        0.36 * waveRipple +
        (lane<selectedLane ? .27 : lane>selectedLane ? .84 : 0)*rackShoulder;
      const z = (row - 15.5) * ROW_SPACING + entryZ + this.rail.value;
      if (!fixed && !this.visibility.intersects(x, y, z)) continue;
      const slope = field(row + 0.5, lane, sx) - field(row - 0.5, lane, sx);
      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(
        slope * 0.024 * (1 - detail) +
          tiltX +
          0.045 * waveRipple * (this.darkMode ? 1 : -1),
        0,
        tiltZ,
      );
      this.dummy.scale.set(1,1,SHEET_DEPTH_SCALE);
      this.dummy.updateMatrix();
      this.shadowCoverage?.add(this.dummy.matrix);
      if (!this.drawCoverage.contains(x, y, z)) continue;
      const i = this.drawnCells.length;
      this.ensureInstanceCapacity(i + 1);
      this.drawnCells.push(cell);
      const tint=this.theme.sample(cell,this.themeClock);
      this.films?.add(this.dummy.matrix,tint);
      this.themeUpdates?.scalar(i,tint);
      this.matrixUpdates!.set(i * 16, this.dummy.matrix.elements);
    }
    const countChanged = this.instances[0].count !== this.drawnCells.length;
    const visibleMatricesChanged = this.matrixUpdates!.commit();
    const shadowMatricesChanged = this.shadowCoverage?.commit() ?? false;
    const filmChanged=this.films?.commit();
    const matricesChanged = visibleMatricesChanged || shadowMatricesChanged;
    for (const inst of this.instances) {
      inst.count = this.drawnCells.length;
    }
    // Defer bounding sphere rebuild lazily until pickCell() actually runs on pointer interaction.
    if (matricesChanged || countChanged) this.boundsDirty = true;
    this.themeUpdates?.commit();
    this.resin.update(this.light,this.model.position,this.instances[0],this.outgoing,
      aperture*(1-.18*this.glideMix)*(1-.74*fogTheme),spindle ? Math.max(this.detail,spindle.clear) : detail,rackView,source,
      trackingFile ? pose.turn : detail);
    // The wallpaper normally shows neither ink nor art on the shelf. Avoid
    // allocating and uploading a 3952 x 2048 atlas until it is actually used.
    if (!this.spines && (this.printLevel > 0 || art.value > 0)) {
      this.spines = new SpineAtlas(this.scene, this.spineInk);
      this.spines.setDark(this.darkMode);
      this.spines.preload(this.catalog, this.selectedRecord, 96);
    }
    // Keep spine tile indices locked to the frustum-compacted instanceMatrix even
    // during launch zoom, while deferring texture uploads cleanly.
    const strictDeferUpload = false;
    const deferAtlasUpload = activeGlide || cameraMoving || liftMoving || Boolean(this.entranceWave);
    const outgoingProtected = this.outgoingProtected;
    outgoingProtected.length = 0;
    for (const returning of this.outgoing) {
      const id = this.catalog.records[fileAtCell(returning.cell, this.catalog)]?.track?.id;
      if (id) outgoingProtected.push(id);
    }
    this.spines?.update(
      this.drawnCells,
      this.instances[0],
      this.catalog,
      this.selectedCell,
      matricesChanged || countChanged,
      this.renderer,
      deferAtlasUpload,
      outgoingProtected,
      strictDeferUpload,
    );
    let neighborTop = -Infinity;
    const lane = selectedLane,
      row = selectedRow;
    for (let r = row - 5; r <= row + 5; r++) {
      if (r !== row)
        neighborTop = Math.max(neighborTop, -4.6 + field(r, lane) + 3.76);
    }
    for (const o of this.outgoing) {
      if (o.cell.lane === lane && Math.abs(o.cell.row - row) <= 5) {
        neighborTop = Math.max(neighborTop, o.group.position.y + 3.76);
      }
    }
    this.clearance = this.model.position.y - neighborTop;
    this.canInspect =
      Boolean(this.targetDetail) &&
      detail > 0.9 && (!trackingFile || pose.dock>.98) &&
      this.pulseGain < 0.01 &&
      this.clearance > 0.3;
    this.container.dataset.inspection =
      this.returnY !== null
        ? "aligning"
        : this.canInspect
          ? "ready"
          : this.targetDetail
            ? "lifting"
            : "preview";
    const focalPoint = this.detailPoint.copy(this.model.position);
    focalPoint.y += 2;
    focalPoint.applyMatrix4(this.camera.matrixWorldInverse);
    const bokehUniforms = this.bokeh.uniforms as Record<
      string,
      { value: number }
    >;
    const softField=shelfHaze*(1-this.printLevel)*(1-detail);
    bokehUniforms.archiveField.value=softField;
    bokehUniforms.focus.value = -focalPoint.z-.24*softField;
    const filament=(this.bokeh.uniforms as Record<string,{value:THREE.Vector4}>).filament.value;
    const gate=this.detailPoint.copy(source);
    gate.x-=2.19;
    gate.y+=2.13+.29*rackShoulder;
    gate.project(this.camera);
    filament.set(.5+.5*gate.x,.5+.5*gate.y,this.resin.slot.w,shelfHaze+inspectionHaze*(1-pose.turn));
    bokehUniforms.aperture.value =
      (THREE.MathUtils.lerp(0.00018, 0.00052, detail) *
        this.quality.depthOfField * (1-.98*panel) * (1 + (this.pv ? .42*(1-this.printLevel)*(1-detail) : 0))) /
      100;
    this.renderer.info.reset();
    if (!cue || cue.opacity===0)this.film?.release();
    // Keep all simulation and picking current. Reuse the composited canvas only
    // when its actual inputs are identical, including late textures and materials.
    const state = this.renderState;
    this.scene.updateMatrixWorld();
    // A changed instance buffer already proves the image changed. Avoid a
    // material/matrix snapshot on those busy frames; capture when it settles.
    if (
      matricesChanged || filmChanged || themeActive ||
      (this.sectionStrip.strip.visible && !this.reduced) ||
      mechActive ||
      Boolean(this.spines?.hasPendingTexture)
    ) {
      state.invalidate();
    } else {
      state.begin();
      if (this.spines) state.add(this.spines.stateVersion);
      state.add(this.resin.texture.version,this.resin.rack.value);
      const {slot,key,keyColor}=this.resin;
      state.floats(filament.x,filament.y,filament.z,filament.w,softField);
      state.floats(slot.x,slot.y,slot.z,slot.w,key.x,key.y,key.z,key.w,keyColor.r,keyColor.g,keyColor.b);
      state.block(this.camera.projectionMatrix.elements);
      state.block(this.camera.matrixWorldInverse.elements);
      state.floats(
        this.camera.position.x, this.camera.position.y, this.camera.position.z,
        fog.near,
        fog.far,
        this.themeAmount,
        this.subduedIndex.value,
        this.printLevel, art.value,
        bokehUniforms.focus.value,
        bokehUniforms.aperture.value,
      );
      this.scene.traverse((object) => {
        state.add(object.id, Number(object.visible));
        if (!(object instanceof THREE.Mesh)) return;
        object.modelViewMatrix.multiplyMatrices(
          this.camera.matrixWorldInverse,
          object.matrixWorld,
        );
        object.normalMatrix.getNormalMatrix(object.modelViewMatrix);
        state.block(object.modelViewMatrix.elements);
        state.block(object.normalMatrix.elements);
        state.block(object.matrixWorld.elements);
        const mat = object.material as THREE.MeshPhysicalMaterial;
        // Three increments material.version for its own double-sided transmission
        // passes. Track application-controlled inputs, not that render-side counter.
        state.add(
          object.geometry.id,
          mat.uuid,
          mat.map?.uuid,
          mat.map?.version ?? 0,
        );
        state.floats(
          mat.opacity,
          mat.roughness,
          mat.metalness,
          mat.transmission,
          mat.thickness,
          mat.attenuationDistance,
          mat.clearcoat,
          mat.clearcoatRoughness,
          // The section strip uses ShaderMaterial, which has no color field.
          mat.color?.r ?? 0,
          mat.color?.g ?? 0,
          mat.color?.b ?? 0,
          mat.attenuationColor?.r ?? 0,
          mat.attenuationColor?.g ?? 0,
          mat.attenuationColor?.b ?? 0,
        );
        for (const name of [
          "appearance",
          "glassClarity",
          "themeAmount",
          "subduedIndex",
        ])
          state.floats(object.userData[name]?.value ?? 0);
        if (object instanceof THREE.InstancedMesh)
          state.add(
            object.count,
            object.instanceMatrix.version,
            this.themeAttribute?.version ?? 0,
          );
      });
      if (!state.end()) return;
    }
    // Maintain consistent full configured quality (AO, soft DOF, transmission, continuous shadows)
    // throughout entrance waves and transitions so there is never a visible quality pop.
    this.ao.setStrength(this.pv ? THREE.MathUtils.lerp(.34-.04*this.themeAmount,.06,ease(detail)) : .42);
    const wantAO = this.quality.aoSamples > 0;
    if (this.ao.enabled !== wantAO) this.ao.enabled = wantAO;
    const wantBokeh = this.quality.depthOfField > 0;
    if (this.bokeh.enabled !== wantBokeh) this.bokeh.enabled = wantBokeh;
    if (this.renderer.transmissionResolutionScale !== this.quality.transmission) {
      this.renderer.transmissionResolutionScale = this.quality.transmission;
    }
    const shadow = this.shadowState;
    shadow.begin();
    shadow.add(
      this.light.shadow.mapSize.x,
      Number(this.renderer.shadowMap.enabled),
    );
    shadow.block(this.light.matrixWorld.elements);
    shadow.block(this.light.target.matrixWorld.elements);
    this.scene.traverseVisible((object) => {
      if (!(object instanceof THREE.Mesh) || !object.castShadow) return;
      shadow.add(object.id, object.geometry.id);
      shadow.block(object.matrixWorld.elements);
      if (object instanceof THREE.InstancedMesh)
        shadow.add(object.count, object.instanceMatrix.version);
    });
    this.renderer.shadowMap.needsUpdate =
      shadow.end() || this.light.shadow.needsUpdate;
    if(!cue || cue.opacity<1 || !this.mechanism){
      this.composer.render();
    }
    if(cue && cue.opacity>0 && this.mechanism){
      this.film??=new FilmShot(this.composer.renderTarget2);
      const actualSpan=2*renderedDistance*Math.tan(THREE.MathUtils.degToRad(this.camera.fov*.5));
      this.film.draw(this.renderer,this.scene,this.mechanism,cue,actualSpan,this.themeAmount,this.camera,this.cameraAim);
    }
    if (this.returnChecks) this.checkReturnFrame();
  }
  projectCard(x: number, y: number) {
    this.model.updateMatrixWorld(true);
    const p = this.model
      .localToWorld(new THREE.Vector3(x, y, 0.255))
      .project(this.camera);
    return [
      ((p.x + 1) * this.container.clientWidth) / 2,
      ((1 - p.y) * this.container.clientHeight) / 2,
    ];
  }
  get decryptionFrame() {
    return this.decryption.frame;
  }
  // A study already shows the exposed mechanism. Join the extraction at
  // the face-on pose, before the glass and section index move into place.
  resumeProfile() {
    if(!this.targetDetail || !profileFrame(this.container.clientWidth,this.container.clientHeight).enabled)return;
    this.sectionTime=2.41;
    this.profile=true;
    this.shotSkipped=false;
    this.filingPath=false;
    this.returnY=null;
    this.invalidate();
  }
  finishDecryption() {
    this.decryption.finish();
    // Accelerate the same shot without teleporting the glass.
    this.shotSkipped = true;
    this.studyPause = 1;
    this.invalidate();
  }
  get detailVisibility() {
    return ease((this.detail - 0.25) / 0.55) * (this.pv ? ease((this.studyReadout-.45)/.55) : 1);
  }
}

