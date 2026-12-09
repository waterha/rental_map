import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(here,'../..');
const require=createRequire(path.join(root,'.local/video-tools/node_modules/runtime.cjs'));
const {chromium}=require('playwright');
const output=path.join(here,'output'),frames=path.join(output,'frames');
await mkdir(frames,{recursive:true});
const files={'/':path.join(here,'index.html'),'/index.html':path.join(here,'index.html'),'/film.js':path.join(here,'film.js'),'/beat-data.js':path.join(here,'beat-data.js'),'/map-data.js':path.join(root,'media/intro/map-data.js')};
const server=createServer(async(req,res)=>{const file=files[new URL(req.url,'http://localhost').pathname];if(!file){res.writeHead(404).end();return}try{res.setHeader('Content-Type',file.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8');res.end(await readFile(file))}catch(e){res.writeHead(500).end(String(e))}});
server.listen(0,'127.0.0.1');await once(server,'listening');
let browser;const errors=[];
try{
 browser=await chromium.launch({headless:true,channel:'msedge',args:['--hide-scrollbars','--font-render-hinting=none']});
 const page=await browser.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1});
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});
 await page.evaluate(()=>document.fonts.ready);
 const meta=await page.evaluate(()=>({duration:window.PROMO_DURATION,cuts:window.PROMO_CUTS,bpm:window.BEAT_DATA.bpm}));
 if(errors.length)throw Error(errors.join('\n'));
 console.log('Timeline',JSON.stringify(meta));
 for(const t of [1.8,5.5,8.4,13.8,20,26,32.8,37.5]){
  await page.evaluate(t=>window.renderAt(t),t);
  await page.screenshot({path:path.join(output,`preview-${t.toFixed(1)}.png`)});
 }
 if(process.argv.includes('--stills')){console.log('Preview images ready');}
 else {
  for(let i=0;i<1200;i++){
   const filename=path.join(frames,`${String(i).padStart(5,'0')}.jpg`);
   if(process.argv.includes('--resume')){try{await access(filename);continue}catch{}}
   const image=await page.evaluate(t=>{window.renderAt(t);return document.querySelector('canvas').toDataURL('image/jpeg',.96).split(',')[1]},i/30);
   await writeFile(filename,Buffer.from(image,'base64'));
   if(i%120===0)console.log(`Frames ${i}/1200 (${i/12}%)`);
  }
  if(errors.length)throw Error(errors.join('\n'));
  await writeFile(path.join(output,'render-info.json'),JSON.stringify({...meta,width:1920,height:1080,fps:30,frames:1200,method:'Deterministic Canvas animation → JPEG image sequence → FFmpeg H.264/AAC',sourceAudio:'C019c - We Never（芷若初見）.mp3',chapters:['项目开场','行政区下钻','地图找房','合区浏览','地铁图层','发布与管理','GitHub结尾']},null,2));
  await browser.close();browser=null;server.close();
  const ffmpeg=process.env.FFMPEG_PATH;if(!ffmpeg)throw Error('Set FFMPEG_PATH to an installed FFmpeg executable');
  const video=path.join(output,'租房版图-40秒音乐踩点介绍.mp4');
  const child=spawn(ffmpeg,['-y','-hide_banner','-loglevel','warning','-framerate','30','-start_number','0','-i',path.join(frames,'%05d.jpg'),'-i',path.join(here,'audio.wav'),'-map','0:v:0','-map','1:a:0','-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p','-c:v','libx264','-preset','slow','-crf','18','-pix_fmt','yuv420p','-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:a','aac','-b:a','256k','-ar','48000','-t','40','-movflags','+faststart',video],{stdio:'inherit'});
  const [code]=await once(child,'exit');if(code!==0)throw Error(`FFmpeg exit code ${code}`);
  console.log('Exported '+video);
 }
}finally{await browser?.close();server.close();}
