function example(start, offset = 0) {
  const spans = []
  const sources = [
    ['Figma', ''],
    ['Helium', 'github.com'],
    ['Visual Studio Code', ''],
    ['Slack', ''],
    ['Helium', 'linear.app'],
    ['Notion', ''],
    ['Helium', 'docs.google.com'],
    ['Mail', ''],
  ]
  let seed = 43 + offset
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  function add(a, b, app, site, display, kind) {
    spans.push({ from: start + a * 1000, to: start + b * 1000, value: { app, site, display, kind } })
  }
  const slots = [
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 13, 22, 17, 28, 30, 24, 29, 25, 11, 0, 5, 21, 29, 26, 30, 19,
    24, 10, 2, 14, 24, 17, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ]
  slots.forEach((v, i) => {
    if (!v) return
    let time = i * 1800
    const end = time + Math.min(1800, Math.round(v * 60 * (0.78 + rand() * 0.32)))
    const source = [0, 2, 0, 1, 3, 2, 4, 0, 1, 5, 6, 7][Math.floor(rand() * 12)]
    while (time < end) {
      const finish = Math.min(end, time + Math.round(220 + rand() * 740))
      add(time, finish, ...sources[time === i * 1800 ? source : Math.floor(rand() * 5)], 'Display 1', 'focus')
      time = finish
    }
    if ([17, 18, 19, 22, 27, 28, 29, 34, 35].includes(i)) {
      add(
        i * 1800,
        end,
        'net.imput.helium',
        i === 22 || i === 34 ? 'twitch.tv' : 'youtube.com',
        'Display 2',
        'side',
      )
    }
    if (i === 28) add(i * 1800, end - 305, 'net.imput.helium', 'vimeo.com', 'Display 3', 'side')
  })
  return spans
}
function duration(ms) {
  const n = Math.round(ms / 1000)
  return [Math.floor(n / 3600), Math.floor((n % 3600) / 60), n % 60]
}
function format(ms) {
  const [h, m, s] = duration(ms)
  return [h && h + 'h', m && m + 'm', s + 's'].filter(Boolean).join(' ')
}
function union(rows) {
  let total = 0,
    end = -Infinity
  for (const r of [...rows].sort((a, b) => a.from - b.from)) {
    total += Math.max(0, r.to - Math.max(r.from, end))
    end = Math.max(end, r.to)
  }
  return total
}
function rank(rows, key) {
  const groups = new Map()
  for (const row of rows) {
    const name = key(row.value)
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name).push(row)
  }
  return Array.from(groups, ([name, list]) => ({ name, list, time: union(list) })).sort(
    (a, b) => b.time - a.time,
  )
}
function buckets(rows, start, end, size) {
  const bins = Array.from({ length: Math.ceil((end - start) / size) }, () => new Map())
  for (const row of rows) {
    for (let t = Math.max(start, row.from); t < Math.min(end, row.to); ) {
      const i = Math.floor((t - start) / size),
        until = Math.min(row.to, start + (i + 1) * size, end)
      const key = row.value.site || row.value.app
      bins[i].set(key, (bins[i].get(key) || 0) + until - t)
      t = until
    }
  }
  return bins
}
