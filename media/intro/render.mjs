import { createRequire } from 'node:module'
import { readFile, mkdir, writeFile, readdir, access } from 'node:fs/promises'
import { createServer } from 'node:http'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { createSoundtrack } from './soundtrack.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const args = new Set(process.argv.slice(2))
const output = path.join(here, 'output')
const fps = 30, width = 1920, height = 1080
await mkdir(output, { recursive: true })
const packageRoot = process.env.VIDEO_NODE_MODULES || path.join(root, '.local/video-tools/node_modules')
const localRequire = createRequire(path.join(packageRoot, '__video_runtime__.cjs'))
const { chromium } = localRequire('playwright')
async function exists(name) { try { await access(name); return true } catch { return false } }
let ffmpeg = process.env.FFMPEG_PATH
if (!ffmpeg) {
  try { const candidate = localRequire('ffmpeg-static'); if (await exists(candidate)) ffmpeg = candidate } catch {}
}
if (!ffmpeg) {
  const dir = path.join(root, '.local/video-python/imageio_ffmpeg/binaries')
  if (await exists(dir)) ffmpeg = (await readdir(dir)).filter(name => /^ffmpeg.*\.exe$/.test(name)).map(name => path.join(dir, name))[0]
}
if (!ffmpeg) {
  const result = spawnSync('python',['-c','import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'],{encoding:'utf8',windowsHide:true})
  const candidate = result.status === 0 ? result.stdout.trim() : ''
  if (candidate && await exists(candidate)) ffmpeg = candidate
}
ffmpeg ||= 'ffmpeg'
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' }
const allowed = new Set(['index.html','styles.css','animation.js','map-data.js'])
const server = createServer(async (req, res) => {
  const name = new URL(req.url,'http://localhost').pathname.slice(1) || 'index.html'
  if (!allowed.has(name)) { res.writeHead(404).end(); return }
  try { res.writeHead(200, { 'Content-Type':mime[path.extname(name)],'Cache-Control':'no-store' });res.end(await readFile(path.join(here,name))) }
  catch { res.writeHead(500).end() }
})
server.listen(0,'127.0.0.1');await once(server,'listening')
let browser, encoder
const browserOptions = { headless:true, args:['--hide-scrollbars','--disable-background-timer-throttling','--disable-renderer-backgrounding','--font-render-hinting=none'] }
if (process.env.VIDEO_BROWSER_PATH) browserOptions.executablePath = process.env.VIDEO_BROWSER_PATH
else if (process.platform === 'win32') browserOptions.channel = 'msedge'
try {
  browser = await chromium.launch(browserOptions)
  const page = await browser.newPage({viewport:{width,height},deviceScaleFactor:1})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.route('**/*',route => {
    if (route.request().url().startsWith(`http://127.0.0.1:${server.address().port}/`)) return route.continue()
    return route.abort()
  })
  await page.goto(`http://127.0.0.1:${server.address().port}/?export=1`,{waitUntil:'networkidle'})
  await page.evaluate(()=>document.fonts.ready)
  const { duration, playbackRate } = await page.evaluate(()=>({duration:window.PROMO_DURATION,playbackRate:window.PROMO_PLAYBACK_RATE}))
  const frames = Math.round(duration * fps)
  if(errors.length) throw new Error(errors.join('\n'))
  const layout = await page.evaluate(({frames,fps})=>{
    for(let frame=0;frame<=frames;frame++){
      window.renderAt(frame/fps)
      const issues=window.validateLayout()
      if(issues.length)return {checkedFrames:frame+1,atSeconds:frame/fps,issues}
    }
    return {checkedFrames:frames+1,issues:[]}
  },{frames,fps})
  if(layout.issues.length)throw new Error(`Layout check failed: ${JSON.stringify(layout)}`)
  console.log(`Layout check: ${layout.checkedFrames} frames, no overlapping content boxes`)
  // Check every camera sample before export; the persistent map must not jump
  // when captions, panels or layers change. Use projected world anchors.
  const motion = await page.evaluate(({frames,fps})=>{
    let previous, maxStep=0, maxStepAt=0
    for(let frame=0;frame<=frames;frame++) {
      const state=window.renderAt(frame/fps), c=state.camera
      if(previous) for(const [x,y] of [[600,0],[1280,540],[1920,1080]]) {
        const dx=(x-c.x)*c.z-(x-previous.x)*previous.z
        const dy=(y-c.y)*c.z-(y-previous.y)*previous.z
        const distance=Math.hypot(dx,dy)
        if(distance>maxStep){maxStep=distance;maxStepAt=frame/fps}
      }
      previous=c
    }
    return {maxCameraStepPixels:maxStep,atSeconds:maxStepAt}
  },{frames,fps})
  if(motion.maxCameraStepPixels>5) throw new Error(`Camera discontinuity: ${JSON.stringify(motion)}`)
  console.log(`Motion check: maximum camera step ${motion.maxCameraStepPixels.toFixed(2)} pixels per frame`)
  if (!args.has('--video-only')) {
    for (const t of [0,2.5,4.8,7.5,10.8,14.5,16.8,20.5,23.8,27.5,30.5,33.5,35.8]) {
      await page.evaluate(time=>window.renderAt(time),t)
      await page.screenshot({path:path.join(output,`v7-frame-${t.toFixed(1).replace('.','-')}.png`),type:'png'})
      console.log(`Preview frame: ${t}s`)
    }
  }
  if (!args.has('--stills')) {
    const audio = await createSoundtrack(path.join(output,'soundtrack-v7.wav'))
    const video = path.join(output,'rental-map-intro-36s-v7.mp4')
    const logs=[]
    encoder = spawn(ffmpeg,['-y','-hide_banner','-loglevel','warning','-f','image2pipe','-framerate',String(fps),'-vcodec','mjpeg','-i','pipe:0','-i',audio,'-map','0:v:0','-map','1:a:0','-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p','-c:v','libx264','-preset','medium','-crf','18','-pix_fmt','yuv420p','-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-af',`atempo=${playbackRate},loudnorm=I=-15:TP=-2.5:LRA=9`,'-c:a','aac','-b:a','192k','-ar','48000','-t',String(duration),'-movflags','+faststart',video],{stdio:['pipe','ignore','pipe']})
    const completed = new Promise((resolve,reject)=>{
      encoder.once('error',reject);encoder.once('exit',code=>code===0?resolve():reject(new Error(`FFmpeg exited ${code}: ${logs.join('').slice(-1800)}`)))
    })
    // Attach a rejection handler immediately; errors are rethrown when awaited.
    completed.catch(()=>{})
    encoder.stderr.on('data',chunk=>logs.push(chunk.toString()))
    encoder.stdin.on('error',()=>{})
    for(let frame=0;frame<frames;frame++) {
      await page.evaluate(time=>window.renderAt(time),frame/fps)
      const jpg=await page.screenshot({type:'jpeg',quality:95,animations:'allow',caret:'hide'})
      if(encoder.exitCode !== null) await completed
      if(!encoder.stdin.write(jpg)) await once(encoder.stdin,'drain')
      if(frame%90===0) console.log(`Rendering ${frame}/${frames} frames (${Math.round(frame/frames*100)}%)`)
    }
    encoder.stdin.end();await completed
    if(errors.length) throw new Error(errors.join('\n'))
    await writeFile(path.join(output,'render-info-v7.json'),JSON.stringify({title:'租房版图 · 位置附近，一眼找房',width,height,fps,duration,frames,playbackRate,motion,video:'rental-map-intro-36s-v7.mp4',audio:'Original 120 BPM energetic drums, staccato chords and bright melody; no sustained drone; no voiceover',github:'https://github.com/waterha/rental_map',callToAction:'觉得好的点点 Star',layout,projectCard:'isolated full-screen GitHub opener, 0–4.5s',visualStyle:'separate narrative and map columns; sequential panel changes; isolated outro',features:['nearby rentals','rental details','merged districts','metro layer'],externalRequests:0,source:'HTML/CSS/JS deterministic animation + FFmpeg'},null,2))
    console.log(`Exported ${video}`)
  }
} finally {
  if(encoder && encoder.exitCode===null) encoder.kill()
  await browser?.close();server.close()
}
