import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

// Original 120 BPM score; each voice ends explicitly, with no drone or pad.
export async function createSoundtrack(destination) {
  const rate = 48000, duration = 36, count = rate * duration
  const left = new Float32Array(count), right = new Float32Array(count)
  const tau = Math.PI * 2
  let seed = 74291
  const noise = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2147483648 - 1 }
  function voice(start, length, gain, pan, sample) {
    const begin = Math.round(start * rate), samples = Math.round(length * rate)
    const l = Math.sqrt((1 - pan) * .5), r = Math.sqrt((1 + pan) * .5)
    for (let n = 0; n < samples && begin + n < count; n++) {
      const t = n / rate
      const envelope = Math.min(1, t / .003) * Math.min(1, (length - t) / .018)
      const value = sample(t, n) * envelope * gain
      left[begin + n] += value * l; right[begin + n] += value * r
    }
  }
  function pluck(start, midi, gain = .16, pan = 0, length = .19) {
    const hz = 440 * 2 ** ((midi - 69) / 12)
    voice(start, length, gain, pan, t => (Math.sin(tau * hz * t + .55 * Math.sin(tau * hz * 2 * t) * Math.exp(-t * 34)) + .13 * Math.sin(tau * hz * 3 * t)) * Math.exp(-t * 19))
  }
  function kick(start, gain) {
    voice(start, .125, gain, 0, t => Math.sin(tau * (74 * t + 76 * .018 * (1 - Math.exp(-t / .018)))) * Math.exp(-t * 39))
  }
  function snare(start, gain) {
    let previous = 0
    voice(start, .105, gain, .04, t => {
      const current = noise(), high = current - previous; previous = current
      return (.7 * high + .22 * Math.sin(tau * 210 * t)) * Math.exp(-t * 40)
    })
  }
  function hat(start, gain, pan) {
    let previous = 0
    voice(start, .029, gain, pan, t => { const current = noise(), high = current - previous; previous = current; return high * Math.exp(-t * 125) })
  }
  const chords = [[60,64,67],[59,62,67],[60,64,69],[60,65,69]]
  const melody = [[72,76,79,76,74,76,79,81],[79,74,76,79,83,81,79,74],[81,79,76,72,76,79,81,84],[81,77,76,72,74,76,79,76]]
  for (let bar = 0; bar < 17; bar++) {
    const start = bar * 2, build = bar < 2 ? .60 : bar < 7 ? .82 : 1
    for (const beat of [0,1,2,3]) kick(start + beat * .5, .43 * build)
    for (const beat of [1,3]) snare(start + beat * .5, .20 * build)
    for (let eighth = 0; eighth < 8; eighth++) hat(start + eighth * .25, (eighth % 2 ? .072 : .042) * build, eighth % 2 ? .32 : -.32)
    if (bar >= 7) kick(start + 1.75, .25)
    for (const offbeat of [.25,1.25]) chords[bar % 4].forEach((note, index) => pluck(start + offbeat + index * .009, note, .12 * build, (index - 1) * .32, .17))
    melody[bar % 4].forEach((note, index) => {
      if (bar < 2 && index % 2) return
      pluck(start + index * .25, note, (index % 4 === 0 ? .21 : .14) * build, (index % 3 - 1) * .18)
    })
    if ([1,6,9,13,16,18].includes(bar)) for (let i = 0; i < 3; i++) snare(start + 1.625 + i * .125, .06 + i * .025)
  }
  kick(34, .45)
  ;[72,76,79,84].forEach((note,index) => pluck(34 + index * .12, note, .23, (index - 1.5) * .18, .32))
  ;[79,76,72].forEach((note,index) => pluck(35 + index * .18, note, .16, 0, .29))
  for (const cue of [4.5,9.75,16.3,19.2,24.35,32]) {
    pluck(cue,84,.075,-.2,.12); pluck(cue + .09,88,.06,.2,.13)
  }
  let peak = 0
  for (let n = 0; n < count; n++) peak = Math.max(peak, Math.abs(left[n]), Math.abs(right[n]))
  const gain = .86 / Math.max(.01, peak)
  const pcm = Buffer.alloc(44 + count * 4)
  pcm.write('RIFF',0);pcm.writeUInt32LE(pcm.length-8,4);pcm.write('WAVEfmt ',8);pcm.writeUInt32LE(16,16);pcm.writeUInt16LE(1,20);pcm.writeUInt16LE(2,22);pcm.writeUInt32LE(rate,24);pcm.writeUInt32LE(rate*4,28);pcm.writeUInt16LE(4,32);pcm.writeUInt16LE(16,34);pcm.write('data',36);pcm.writeUInt32LE(count*4,40)
  for (let n = 0; n < count; n++) {
    const fade = Math.min(1, n / (rate * .02), (count - n) / (rate * .35))
    pcm.writeInt16LE(Math.round(left[n] * gain * fade * 32767),44+n*4)
    pcm.writeInt16LE(Math.round(right[n] * gain * fade * 32767),46+n*4)
  }
  await mkdir(path.dirname(destination),{recursive:true});await writeFile(destination,pcm)
  return destination
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await createSoundtrack(path.resolve(process.argv[2] || 'media/intro/output/soundtrack-v7.wav'))
  console.log('Created original 120 BPM drums, staccato chords and bright melody; no sustained drone.')
}
