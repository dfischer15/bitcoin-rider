// Bitcoin Rider — global config + Blockstream brand tokens
window.BR = window.BR || {};

BR.BRAND = {
  blue: '#00C3FF',        // Blockstream Blue (primary)
  blueDark: '#1187C1',    // Secondary
  bg: '#111316',          // Space Grey
  card: '#1D2127',        // Card Grey
  icons: '#2B313B',       // Icons on cards
  body: '#B5BDC2',        // Body copy (dark mode)
  white: '#FFFFFF',
  orange: '#F7931A',      // Bitcoin orange — chart/terrain only
  red: '#FF5454',
};

BR.PERIODS = {
  '3M':  { days: 90,   pxPerPoint: 140 },
  '6M':  { days: 180,  pxPerPoint: 120 },
  '1Y':  { days: 365,  pxPerPoint: 110 },
  'ALL': { days: 'max', pxPerPoint: 90, maxPoints: 800 },
};

BR.PHYSICS = {
  gravity: 1.0,
  maxWheelSpin: 2.1,       // rad/step cap for the rear wheel (visual + grip)
  gasSpinDelta: 0.09,
  drivePush: 0.26,         // direct acceleration along the slope while grounded —
  maxSpeed: 27,            // wheel friction alone can't push past slip, this can
  brakeFactor: 0.92,
  airTorque: 0.025,        // angular velocity delta per frame while airborne
  groundLean: 0.0045,
  jumpVelocity: 13,
  maxSlopeDeg: 45,         // terrain amplitude is scaled so no segment exceeds this
  ampTarget: 1800,         // desired peak-to-trough height in world px
};

BR.SCORING = {
  ptsPerPx: 1 / 30,        // distance points
  backflip: 150,
  frontflip: 180,
  airPtsPerSec: 40,        // landing bonus per second of air
  supermanAirSec: 2.2,     // air time that earns the big bonus
  superman: 500,
  coin: 25,                // sat pickup value
};

BR.NITRO = {
  max: 100,
  drainPerSec: 38,
  boostSpinMult: 1.45,     // wheel spin cap multiplier while boosting
  boostPush: 0.42,         // extra velocity along chassis heading per step
  earnFlip: 25,            // nitro per landed flip
  earnSuperman: 40,
};

BR.COMBO = {
  windowMs: 4500,          // land the next trick within this to chain
  maxMult: 5,
};

// ---------------------------------------------------------------------------
// Shared leaderboard (Supabase). Leave URL empty to run with localStorage
// scores only. See README.md + supabase-schema.sql for the 5-minute setup.
// ---------------------------------------------------------------------------
BR.SUPABASE_URL = '';
BR.SUPABASE_ANON_KEY = '';
