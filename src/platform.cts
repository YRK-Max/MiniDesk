const path: typeof import('node:path') = require('node:path')
const os: typeof import('node:os') = require('node:os')
const {
  execFile,
  execFileSync,
}: typeof import('node:child_process') = require('node:child_process')
const { promisify }: typeof import('node:util') = require('node:util')
const runFile = promisify(execFile)
const windows = process.platform === 'win32'
const terminalName = windows ? 'PowerShell' : 'tmux'
function localPath(s: string, platform = process.platform) {
  if (/[\0\r\n]/.test(s)) return false
  return platform === 'win32'
    ? /^[a-z]:[\\/]/i.test(s) &&
        !/[:"<>|?*]/.test(s.slice(2)) &&
        !s.split(/[\\/]/).some((part) => /[. ]$/.test(part))
    : s.startsWith('/')
}
function isDiskRoot(folder: string) {
  const resolved = path.resolve(folder)
  return resolved === path.parse(resolved).root
}
function inside(base: string, file: string, api = path) {
  const rel = api.relative(base, file)
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + api.sep) && !api.isAbsolute(rel))
}
function candidates(name: string, platform = process.platform, env = process.env) {
  if (platform === 'win32') {
    const join = path.win32.join
    if (name === 'powershell')
      return [
        join(env.ProgramFiles || 'C:\\Program Files', 'PowerShell', '7', 'pwsh.exe'),
        join(
          env.SystemRoot || 'C:\\Windows',
          'System32',
          'WindowsPowerShell',
          'v1.0',
          'powershell.exe'
        ),
      ]
    if (name !== 'chrome') return []
    return [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA]
      .filter((base): base is string => !!base)
      .flatMap((base) =>
        ['Google/Chrome', 'Chromium'].map((app) => join(base, app, 'Application', 'chrome.exe'))
      )
  }
  if (name === 'chrome' && platform === 'darwin')
    return ['/Applications', path.join(os.homedir(), 'Applications')].flatMap((base) =>
      ['Google Chrome', 'Chromium'].map((n) => path.join(base, n + '.app', 'Contents/MacOS', n))
    )
  const dirs = [
    ...(env.PATH || '').split(':'),
    ...(platform === 'darwin' ? ['/opt/homebrew/bin'] : []),
    '/usr/local/bin',
    '/usr/bin',
    '/usr/sbin',
    '/snap/bin',
  ].filter((p) => p.startsWith('/'))
  return (
    name === 'chrome'
      ? ['google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser']
      : [name]
  ).flatMap((bin) => dirs.map((dir) => path.posix.join(dir, bin)))
}
// Fixed scripts only. Pass paths and account-specific values as environment data.
function powershell(script: string, variables: NodeJS.ProcessEnv, asyncRun: true): Promise<string>
function powershell(script: string, variables?: NodeJS.ProcessEnv, asyncRun?: false): string
function powershell(script: string, variables: NodeJS.ProcessEnv = {}, asyncRun = false) {
  const exe = candidates('powershell', 'win32').at(-1)
  if (!exe) throw Error('PowerShell unavailable')
  const args = [
    '-NoLogo',
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    "$ErrorActionPreference='Stop'; " + script,
  ]
  const options = {
    env: { ...process.env, ...variables },
    encoding: 'utf8' as const,
    windowsHide: true,
    timeout: 20000,
  }
  return asyncRun
    ? runFile(exe, args, options).then((r) => r.stdout.trim())
    : execFileSync(exe, args, options).trim()
}
function privateDirectory(dir: string, created: boolean) {
  powershell(
    `
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl = Get-Acl -LiteralPath $env:MD_PATH
    if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $sid.Value -and $env:MD_NEW -eq '1') { $acl.SetOwner($sid) }
    if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $sid.Value) { throw 'Use a directory owned by your account' }
    if ($env:MD_NEW -eq '1') {
      $acl.SetAccessRuleProtection($true,$false)
      $rule = [Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
      $acl.SetAccessRule($rule)
      Set-Acl -LiteralPath $env:MD_PATH -AclObject $acl
      $acl = Get-Acl -LiteralPath $env:MD_PATH
    }
    foreach ($ace in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])) {
      if ($ace.AccessControlType -eq 'Allow' -and $ace.IdentityReference.Value -notin @($sid.Value,'S-1-5-18','S-1-5-32-544')) {
        throw 'Use a private NTFS directory for MINIDESK_HOME'
      }
    }`,
    { MD_PATH: dir, MD_NEW: created ? '1' : '0' }
  )
}
const api = {
  windows,
  terminalName,
  localPath,
  isDiskRoot,
  inside,
  candidates,
  powershell,
  privateDirectory,
}
export type API = typeof api
module.exports = api
