const path = require('path');
const fs = require('fs');
const root = path.resolve(__dirname, '..');
const esbuild = require(require.resolve('esbuild', {paths:[path.join(root,'frontend')]}));
fs.mkdirSync(path.join(root,'backend/generated'), {recursive:true});
esbuild.buildSync({
  entryPoints:[path.join(root,'frontend/src/mobile-dtr/renderDtr.jsx')],
  outfile:path.join(root,'backend/generated/mobileDtrRenderer.cjs'),
  bundle:true, platform:'node', format:'cjs', target:'node18',
  loader:{'.png':'dataurl','.PNG':'dataurl','.jpg':'dataurl'},
  define:{'import.meta.env':'{}','window.location.origin':'""'},
  minify:true, logLevel:'warning',
});
console.log('Built shared web/mobile DTR renderer.');
