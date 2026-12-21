import { writeFileSync } from 'node:fs'
const names =
  'radio trophy bell bell-ring arrow-right x chart-no-axes-column list-filter target lock-keyhole info sparkles messages-square send mic chevron-right chevron-down arrow-up-right log-out user circle-check wifi-off audio-lines zap medal refresh-cw activity'.split(
    ' ',
  )
let sprite = '<svg xmlns="http://www.w3.org/2000/svg">'
for (const name of names) {
  const { default: parts } = await import(
    '../node_modules/lucide/dist/esm/icons/' + name + '.mjs'
  )
  sprite += '<symbol id="' + name + '" viewBox="0 0 24 24">'
  for (const [tag, attrs] of parts)
    sprite +=
      '<' +
      tag +
      ' ' +
      Object.entries(attrs)
        .map(([k, v]) => k + '="' + v + '"')
        .join(' ') +
      '/>'
  sprite += '</symbol>'
}
writeFileSync('public/icons.svg', sprite + '</svg>')
