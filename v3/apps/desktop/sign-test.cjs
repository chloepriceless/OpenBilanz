// Local, ad-hoc signature only. Never select a distribution identity from the user's keychain.
const { execFileSync } = require('node:child_process')
const { join } = require('node:path')
exports.default = async function (context) {
  if (context.electronPlatformName === 'darwin') {
    const app = join(context.appOutDir, context.packager.appInfo.productFilename + '.app')
    execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' })
  }
}
