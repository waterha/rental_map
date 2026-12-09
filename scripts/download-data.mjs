import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const mapDir = path.join(root, 'data', 'maps')
await mkdir(mapDir, { recursive: true })
const regions = new Map()
async function download(code) {
  const destination = path.join(mapDir, `${code}.json`)
  let data
  try { data = JSON.parse(await readFile(destination, 'utf8')) } catch {
    let last
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetch(`https://geo.datav.aliyun.com/areas_v3/bound/${code}_full.json`, { signal: AbortSignal.timeout(25000) })
        if (!response.ok) throw new Error(`${code}: HTTP ${response.status}`)
        data = await response.json()
        if (!data.features?.length) throw new Error(`Invalid GeoJSON: ${code}`)
        await writeFile(destination, JSON.stringify(data))
        break
      } catch (error) { last = error }
    }
    if (!data) throw last
  }
  for (const feature of data.features) {
    const p = feature.properties
    if (!/^\d{6}$/.test(String(p.adcode)) || p.adcode === 100000) continue
    const item = { code: String(p.adcode), name: p.name, level: p.level, parent: String(code), center: p.center || p.centroid || [0, 0], hasChildren: p.childrenNum > 0 }
    regions.set(item.code, item)
  }
  return data
}
const country = await download('100000')
const provinceCodes = country.features.filter(f => f.properties.childrenNum > 0).map(f => String(f.properties.adcode)).filter(c => /^\d{6}$/.test(c) && c !== '100000')
const cityCodes = ['440100', '440300', '330100', '320100', '320500', '510100', '420100', '610100', '350200', '370200', '430100', '410100', '340100', '530100', '350100', '210200']
const tasks = [...new Set([...provinceCodes, ...cityCodes])]
let cursor = 0
await Promise.all(Array.from({ length: 5 }, async () => {
  while (cursor < tasks.length) {
    const code = tasks[cursor++]
    try { await download(code); console.log(`Map ${code} cached`) } catch (error) { console.error(`Map ${code}: ${error.message}`) }
  }
}))
await writeFile(path.join(root, 'data', 'regions.json'), JSON.stringify([...regions.values()]))
console.log(`${regions.size} regions indexed; ${tasks.length + 1} maps requested.`)
