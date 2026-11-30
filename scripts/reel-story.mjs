// For each "slug|...|storyId" line in data/reels/run (sixth field), saves the
// story's Contentful fields and its channel's name to data/reels/<slug>-story.json,
// and copies the channel image the app shows (public/covers/channel) to
// data/reels/<slug>-channel.webp. Read-only (Delivery API).
import fs from 'node:fs'
const SPACE = 'yl6xhrcd616q', TOKEN = process.env.CONTENTFUL_DELIVERY_TOKEN
if (!TOKEN) { console.log('::error::CONTENTFUL_DELIVERY_TOKEN is not set'); process.exit(0) }
const covers = JSON.parse(fs.readFileSync('src/data/covers.json', 'utf8'))
for (const l of fs.readFileSync('data/reels/run', 'utf8').split('\n').filter(l => l.includes('|'))) {
  const f = l.split('|').map(s => s.trim()), slug = f[0], id = f[5]
  if (!id) continue
  const r = await (await fetch(`https://cdn.contentful.com/spaces/${SPACE}/environments/master/entries?access_token=${TOKEN}&sys.id=${id}&include=1`)).json()
  const e = r.items?.[0]
  if (!e) { console.log(`::error::${slug}: story ${id} not found`); continue }
  const chId = e.fields.channel?.sys?.id
  const ch = (r.includes?.Entry || []).find(x => x.sys.id === chId)
  const hash = chId && covers.channel?.[chId]
  // The original icon, large enough for a 1080-wide frame; the app's 160px copy otherwise.
  const assetId = ch?.fields?.channelIcon?.sys?.id
  const asset = (r.includes?.Asset || []).find(a => a.sys.id === assetId)
  const big = asset?.fields?.file?.url && await fetch(`https:${asset.fields.file.url}?w=600&h=600&fit=fill&fm=png`)
  if (big?.ok) fs.writeFileSync(`data/reels/${slug}-channel.png`, Buffer.from(await big.arrayBuffer()))
  else if (hash) fs.copyFileSync(`public/covers/channel/${chId}-${hash}.webp`, `data/reels/${slug}-channel.webp`)
  fs.writeFileSync(`data/reels/${slug}-story.json`, JSON.stringify({ id, fields: e.fields, channel: ch ? { id: chId, fields: ch.fields } : null, channelImage: big?.ok ? `${slug}-channel.png` : hash ? `${slug}-channel.webp` : null }, null, 1) + '\n')
  console.log(`::notice::${slug}: ${e.fields.storyTitle} / channel ${chId || 'none'} / image ${big?.ok ? 'large' : hash ? 'small' : 'none'}`)
}
