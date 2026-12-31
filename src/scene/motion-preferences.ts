export type MotionKey =
  | "boot"
  | "selectionWave"
  | "idleWave"
  | "pointerParallax"
  | "dragMomentum"
  | "selectionTransition"
  | "detailTransition"
  | "modelDecryption"
  | "documentReveal"
  | "rollingText"
  | "rollingNumbers"
  | "surfaceTransitions"
  | "viewerNavigation"
  | "viewerModelTransition";

export type MotionPreferences = Record<MotionKey, boolean>;

const FULL: MotionPreferences = {
  boot: true,
  selectionWave: true,
  idleWave: true,
  pointerParallax: true,
  dragMomentum: true,
  selectionTransition: true,
  detailTransition: true,
  modelDecryption: true,
  documentReveal: true,
  rollingText: true,
  rollingNumbers: true,
  surfaceTransitions: true,
  viewerNavigation: true,
  viewerModelTransition: true,
};

const REDUCED: MotionPreferences = {
  boot: false,
  selectionWave: false,
  idleWave: false,
  pointerParallax: false,
  dragMomentum: false,
  selectionTransition: false,
  detailTransition: false,
  modelDecryption: false,
  documentReveal: false,
  rollingText: false,
  rollingNumbers: false,
  surfaceTransitions: false,
  viewerNavigation: false,
  viewerModelTransition: false,
};

export function fullMotion(): MotionPreferences {
  return { ...FULL };
}

export function reducedMotion(): MotionPreferences {
  return { ...REDUCED };
}
