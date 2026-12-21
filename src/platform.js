const path = require('node:path')
const os = require('node:os')
const { execFile, execFileSync } = require('node:child_process')
const windows = process.platform === 'win32'
const terminalName = windows ? 'PowerShell' : 'tmux'
function localPath(s, platform = process.platform) {
  if (/[\0\r\n]/.test(s)) return false
  return platform === 'win32'
    ? /^[a-z]:[\\/]/i.test(s) &&
        !/[:"<>|?*]/.test(s.slice(2)) &&
        !s.split(/[\\/]/).some((part) => /[. ]$/.test(part))
    : s.startsWith('/')
}
function isDiskRoot(folder) {
  const resolved = path.resolve(folder)
  return resolved === path.parse(resolved).root
}
function inside(base, file, api = path) {
  const rel = api.relative(base, file)
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + api.sep) && !api.isAbsolute(rel))
}
function candidates(name, platform = process.platform, env = process.env) {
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
      .filter(Boolean)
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
function powershell(script, variables = {}, asyncRun = false) {
  const exe = candidates('powershell', 'win32').at(-1)
  const run = asyncRun ? require('node:util').promisify(execFile) : execFileSync
  const result = run(
    exe,
    [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "$ErrorActionPreference='Stop'; " + script,
    ],
    {
      env: { ...process.env, ...variables },
      encoding: 'utf8',
      windowsHide: true,
      timeout: 20000,
    }
  )
  return asyncRun ? result.then((r) => r.stdout.trim()) : result.trim()
}
function privateDirectory(dir, created) {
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
module.exports = {
  windows,
  terminalName,
  localPath,
  isDiskRoot,
  inside,
  candidates,
  powershell,
  privateDirectory,
}
