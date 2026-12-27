import type { StudyMode } from './optical-study'
import type { CassetteMechanism } from './cassette-mechanism'

export type ShelfView = 'archive' | 'detail'
type View = ShelfView | StudyMode
const ease = (t:number) => {
  const x = Math.max(0, Math.min(1, t))
  return x*x*x*(10+x*(6*x-15))
}

// Both renderers look at the same point, 0.06 above the cassette centre.
// Stop rotating before transferring the glass, but keep the dolly moving.
// The shelf near plane is at 5, so change focal length independently.
export function spindleShot(p:number, aspect:number) {
  const fit=Math.max(1,1.12/aspect)
  const travel=ease((p-.22)/.78)
  return {
    rise:ease(p/.42), follow:ease((p-.025)/.405), face:ease((p-.125)/.415),
    clear:ease((p-.14)/.37), mix:ease((p-.55)/.22),
    paper:1-ease(p/.25), unseal:ease(p/.15),
    lock:1-ease((p-.77)/.23),
    distance:12-5*travel,
    span:(6.15-3.08*travel)*fit,
    aimY:.06,
    rackDrop:0,
    mechanism:undefined as CassetteMechanism|undefined
  }
}
export type SpindleShot=ReturnType<typeof spindleShot>

// The rack and viewer have independent renderers. During their hand-off both
// draw live. Two studies share a framebuffer, so retain just the outgoing
// frame, before changing the camera or releasing the loop render targets.
export function holdStudy(canvas:HTMLCanvasElement) {
  const plate = document.createElement('canvas')
  plate.width = canvas.width
  plate.height = canvas.height
  const ctx = plate.getContext('2d', {alpha:false})
  if (!ctx) return
  ctx.drawImage(canvas,0,0)
  plate.className = 'study-plate'
  plate.setAttribute('aria-hidden','true')
  canvas.parentElement!.before(plate)
  return plate
}

// Driven by the viewer's active frame clock, including pauses and recovery.
// The aperture follows the primary spindle. The sloping gate travels along
// the rack instead, leaving the loop's existing long dolly uninterrupted.
export class StudyPassage {
  private elapsed = 0
  private readonly duration:number
  private readonly gate:HTMLElement
  private readonly base:HTMLElement
  private readonly iris:boolean
  private readonly matched:boolean
  private readonly pivot:number
  private readonly direction:number
  private readonly hud:HTMLElement[]
  private readonly titles:HTMLElement[]
  private readonly rim = document.createElement('div')
  private readonly returning:boolean
  readonly fromLoop:boolean
  private readonly visibility:string
  take=0
  transfer?:StudyMode
  reversing = false
  zoom = 1
  roll = 0
  shot?:SpindleShot

  constructor(private root:HTMLElement, from:View, private to:View,
              private plate?:HTMLCanvasElement, private spindle?:{x:number,y:number}) {
    this.returning = to==='archive'||to==='detail'
    this.gate = plate ? root.querySelector<HTMLElement>('.viewer-canvas')! : root
    this.base = plate ?? document.getElementById('archive')!
    this.fromLoop=from==='infinity'&&!plate
    this.visibility=this.base.style.visibility
    if(this.fromLoop)this.base.style.visibility=''
    this.matched = !plate && (this.fromLoop||from==='optics'||to==='optics')
    this.iris = !this.matched && (from==='optics'||to==='optics')
    this.pivot = spindle?.x ?? (from==='detail'||to==='detail' ? 65 : from==='archive'||to==='archive' ? 35 : 50)
    this.direction = from==='detail'||to==='detail'||from==='infinity' ? -1 : 1
    this.duration = this.fromLoop ? 2.94 : this.matched ? (this.returning ? 2.38 : 2.32) : this.iris ? 1.14 : 1.02
    // Shared viewer headings remain stationary between optical studies.
    this.hud = [...root.querySelectorAll<HTMLElement>(plate
      ? '.viewer-state,.viewer-actions,.viewer-surface'
      : '.viewer-header,.viewer-footer,.viewer-state,.viewer-surface,.viewer-studies')]
    this.titles = plate ? [] : [...this.base.querySelectorAll<HTMLElement>(this.matched ? '#hud' : '#hud > :is(.wordmark,nav,#focus,footer,#detail)')]
    if(!plate)this.base.classList.add('passing')
    this.rim.className='passage-rim '+(this.iris?'aperture':'blade')
    this.rim.setAttribute('aria-hidden','true')
    if(!this.matched)root.after(this.rim)
    root.dataset.passage = from+'-'+to
    this.frame(0)
  }

  frame(dt:number) {
    this.elapsed = Math.max(0,this.elapsed+(this.reversing ? -dt : dt))
    const t = Math.min(1,this.elapsed/this.duration)
    if(this.fromLoop){
      // Lift one sleeve through the optical axis. While the rack holds the
      // face-on file, the same viewer can switch from the loop to its core.
      this.take=Math.min(1,t/.46)
      const arrived=ease((t-.32)/.18)
      // The rack already eases its own dolly and pitch. Remapping an
      // eased clock again would stop on the file and rush the return.
      const p=this.returning ? Math.min(.58,1-t) : Math.max(.47,.55+.45*(t-.51)/.49)
      const pose=this.shot=spindleShot(p,innerWidth/Math.max(1,innerHeight))
      pose.rackDrop=1.25*ease((p-.24)/.21)
      if(this.to!=='detail'&&this.to!=='archive'&&t>=.50)this.transfer=this.to
      const cover=this.transfer ? pose.mix : 1-arrived
      this.gate.style.opacity=String(cover)
      for(const el of this.titles)el.style.opacity=String(pose.paper)
      for(const el of this.hud)el.style.opacity=String(1-ease(t/.23)+(this.transfer?ease((p-.71)/.29):0))
      return t===1
    }
    if(this.matched){
      // Give a freely rotated close-up more time to face the lens again.
      const p=this.returning ? 1-t+.38*t*(1-t)**3 : t
      this.shot=spindleShot(p,innerWidth/Math.max(1,innerHeight))
      this.gate.style.opacity=String(this.shot.mix)
      for(const el of this.titles) el.style.opacity=String(this.shot.paper)
      for(const el of this.hud) el.style.opacity=String(ease((p-.74)/.26))
      return this.reversing ? t===0 : t===1
    }
    const open = ease((t-.06)/.86)
    const gate = this.returning ? 1-open : open
    const dir = this.direction
    const rim = this.rim.style
    rim.opacity=String((this.iris ? 1 : .24)*ease(gate/.08)*(1-ease((gate-.72)/.27)))
    if (this.iris) {
      const x=this.pivot+(this.spindle ? 0 : (44-this.pivot)*ease(t/.67))
      const y=this.spindle?.y ?? 50
      const radius=gate*(1+Math.hypot(innerWidth*Math.max(x,100-x)/100,innerHeight*Math.max(y,100-y)/100))
      this.gate.style.clipPath = `circle(${radius}px at ${x}% ${y}%)`
      rim.left=x+'%'
      rim.top=y+'%'
      rim.width=radius*2+'px'
      rim.transform=`translate(-50%,-50%) rotate(${dir*open*62}deg)`
    } else {
      const x = 132*gate-32
      const angle = Math.atan(.32*innerWidth/innerHeight)
      this.gate.style.clipPath = dir>0
        ? `polygon(0 0,${x+32}% 0,${x}% 100%,0 100%)`
        : `polygon(${100-x}% 0,100% 0,100% 100%,${68-x}% 100%)`
      rim.left=(dir>0 ? x+16 : 84-x)+'%'
      rim.transform=`skewX(${-angle}rad) scaleX(${dir})`
    }
    // Push into the departing object, then ease back onto the new framing.
    // Keep the projected dossier and its type registered as a single layer.
    const push = this.returning ? 1-ease(t) : ease(t/.9)
    const scale = 1+push*(this.iris ? .4 : .21)
    const shift = this.iris ? (50-this.pivot)*(scale-1) : -dir*push*7
    const dy = (50-(this.spindle?.y ?? 50))*(scale-1)
    this.base.style.transform = `translate(${shift}%,${dy}%) scale(${scale})`
    const travel = this.returning ? ease(t/.96) : 1-ease(t)
    this.zoom = 1+travel*(this.iris ? .56 : .29)
    this.roll = dir*travel*(this.iris ? .14 : .055)
    const title = this.returning ? ease((t-.58)/.42) : 1-ease(t/.28)
    for(const el of this.titles) el.style.opacity=String(title)
    for(let i=0;i<this.hud.length;i++){
      const amount = this.returning ? 1-ease(t/.32) : ease((t-.53-i*.022)/.37)
      const el = this.hud[i]
      el.style.opacity = String(amount)
      el.style.translate = `0 ${(1-amount)*(i===0?-16:16)}px`
    }
    return this.reversing ? t===0 : t===1
  }

  dispose() {
    if(this.fromLoop && !this.returning)this.base.style.visibility=this.visibility
    this.gate.style.clipPath = ''
    if(this.matched)this.gate.style.opacity = ''
    this.base.style.transform = ''
    this.base.classList.remove('passing')
    this.rim.remove()
    for(const el of this.titles) el.style.opacity=''
    for(const el of this.hud){
      el.style.opacity = ''
      el.style.translate = ''
    }
    this.plate?.remove()
    if(this.plate) this.plate.width = this.plate.height = 0
    delete this.root.dataset.passage
  }
}
