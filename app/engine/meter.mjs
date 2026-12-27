// The window compositor owns the display clock. While the meter is open
// render to a full-size surface at the GPU's own pace. Only a completed
// WebGL command fence can advance the counter. A screen blit never does.
export function renderMeter(gl) {
  let output, color, width, height, channel, timer, run, notify
  let first, complete, callbacks, waitingSince, pending, latest, active = false
  let failedSize = ''
  const queue = []
  const pixel = new Uint8Array(4)

  function release() {
    if (gl.isContextLost()) return
    for (const sync of queue) gl.deleteSync(sync)
    if (color) gl.deleteRenderbuffer(color)
    if (output) gl.deleteFramebuffer(output)
  }
  function stop() {
    if (!active) return
    active = false
    clearTimeout(timer)
    channel.port1.close()
    channel.port2.close()
    release()
    queue.length = 0
    pending = run = notify = color = output = channel = null
  }
  function allocate() {
    width = gl.canvas.width
    height = gl.canvas.height
    color = gl.createRenderbuffer()
    output = gl.createFramebuffer()
    if (!output || !color) return false
    gl.bindRenderbuffer(gl.RENDERBUFFER,color)
    gl.renderbufferStorage(gl.RENDERBUFFER,gl.RGBA8,width,height)
    gl.bindRenderbuffer(gl.RENDERBUFFER,null)
    gl.bindFramebuffer(gl.FRAMEBUFFER,output)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.RENDERBUFFER,color)
    const ready = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    return ready
  }
  function reset() {
    first = performance.now()
    complete = callbacks = waitingSince = 0
    latest = false
  }
  function valid() {
    return active && !gl.isContextLost() && width === gl.canvas.width && height === gl.canvas.height
  }
  function present() {
    if (!valid()) return
    callbacks++
    if (!latest) return
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,output)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null)
    gl.blitFramebuffer(0,0,width,height,0,0,width,height,gl.COLOR_BUFFER_BIT,gl.NEAREST)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null)
    latest = false
  }
  function retire() {
    while (queue.length) {
      const sync = queue[0]
      const state = gl.clientWaitSync(sync,0,0)
      if (state === gl.TIMEOUT_EXPIRED) break
      if (state !== gl.ALREADY_SIGNALED && state !== gl.CONDITION_SATISFIED) return false
      gl.deleteSync(queue.shift())
      complete++
    }
    return true
  }
  function report() {
    const now = performance.now(), elapsed = now - first
    if (elapsed < 600) return
    notify(Math.round(1000 * complete / elapsed),Math.round(1000 * callbacks / elapsed))
    first = now
    complete = callbacks = 0
  }
  function post() {
    if (active) channel.port2.postMessage(0)
  }
  function pump() {
    if (!valid() || !pending()) { stop(); return }
    if (!retire()) { stop(); return }
    report()
    if (queue.length >= 2) {
      // Do not spin on a saturated device. Yield to input, audio and layout.
      const now = performance.now()
      if (!waitingSince) waitingSince = now
      if (now - waitingSince >= .65) timer = setTimeout(post,1)
      else post()
      return
    }
    waitingSince = 0
    // One real simulation + renderer step per task. The callback may resize
    // the canvas or lose its context, in which case discard this interval.
    if (!run() || !valid()) { stop(); return }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
    if (!sync) { stop(); return }
    queue.push(sync)
    gl.flush()
    latest = true
    post()
  }
  function tick(render,enabled,reading) {
    if (active && !valid()) stop()
    if (!active) {
      if (gl.isContextLost()) return false
      if (failedSize === gl.canvas.width + 'x' + gl.canvas.height) return false
      if (!allocate()) {
        failedSize = width + 'x' + height
        release()
        color = output = null
        return false
      }
      channel = new MessageChannel()
      failedSize = ''
      channel.port1.onmessage = pump
      active = true
      run = render
      pending = enabled
      notify = reading
      reset()
      pump()
    }
    present()
    return active
  }
  // A device with no space for another display image can still give a
  // real completion count through the ordinary screen path.
  function finishDirect() {
    if (gl.isContextLost()) return false
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
    return !gl.isContextLost()
  }
  return {tick,stop,finishDirect,get output(){return output}}
}
