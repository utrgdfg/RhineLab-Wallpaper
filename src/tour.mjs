const modes=['archive','detail','optics','infinity']

// Each random round visits all four scenes. Never jump straight back to
// the current scene at the boundary between rounds.
export function createTour(random=Math.random){
  let bag=[],deadline=Infinity
  return {
    schedule(t,prefs,reset=false){
      if(reset)bag=[]
      const minutes=Math.max(1,Number(prefs.tourminutes)||1)
      const duration=minutes*60*(prefs.tourrandom ? .75+random()*.5 : 1)
      deadline=t+Math.max(60,duration)
    },
    next(t,current,prefs){
      if(t<deadline)return
      this.schedule(t,prefs)
      if(!prefs.tourrandom)return modes[(modes.indexOf(current)+1)%modes.length]
      bag=bag.filter(mode=>mode!==current)
      if(!bag.length)bag=modes.filter(mode=>mode!==current)
      return bag.splice(Math.floor(random()*bag.length),1)[0]
    }
  }
}
