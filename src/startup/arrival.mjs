const smoother=p=>{
  p=Math.max(0,Math.min(1,p))
  return p*p*p*(p*(p*6-15)+10)
}

// Graceful quintic veil dissolve over 0.88 s into the arriving 3D archive sea.
export function welcomeOpacity(seconds){
  return 1-smoother(seconds/.88)
}

// Unhurried, silk-like 3.8 s tracking arrival across 18 rows with a long,
// feather-soft deceleration tail (zero velocity, acceleration and jerk at rest).
export const waveDuration=3.8
export const waveDistance=18

export function waveProgress(seconds){
  if(seconds<=0)return 0
  if(seconds>=waveDuration)return 1
  const s=smoother(seconds/waveDuration)
  return 1-Math.pow(1-s,1.45)
}

export function waveTravel(seconds){
  if(seconds>=waveDuration)return 0
  return waveDistance*(1-waveProgress(seconds))
}

// Broad, gentle twin-crest swell sweeping smoothly across columns from right to left.
export function arrivalWave(seconds,row,lane){
  if(seconds<=0||seconds>=waveDuration)return 0
  const u=waveProgress(seconds)
  const phase=row+lane*5.05-(25-44*u)
  if(phase < -16 || phase > 22)return 0
  const envIn=smoother(u/.18)
  const envOut=smoother((1-u)/.32)
  const gain=envIn*envOut
  return gain*(1.28*Math.exp(-.5*(phase/3.55)**2)+.42*Math.exp(-.5*((phase-9.2)/3.9)**2))
}
