import { planShot } from './ai.mjs'
import { forecast } from './guides.mjs'
self.onmessage=({data:{id,position,args}})=>{
  if(args) {
    const lines=forecast(position,args)
    self.postMessage({id,lines},[lines.buffer])
  }else self.postMessage({id,shot:planShot(position)})
}
