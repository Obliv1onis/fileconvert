import { build } from 'esbuild'
import { copyFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
const root = fileURLToPath(new URL('../',import.meta.url))
await mkdir(join(root,'public'),{recursive:true})
await Promise.all([
  build({
    absWorkingDir:root, entryPoints:['web/main.jsx'], outfile:'public/app.js',
    platform:'browser', target:['safari16','chrome110','firefox115'], format:'esm',
    bundle:true, jsx:'automatic', jsxImportSource:'preact', minify:true,
    legalComments:'inline', logLevel:'warning', external:['/inter.woff2']
  }),
  copyFile(join(root,'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'),join(root,'public/inter.woff2'))
])
