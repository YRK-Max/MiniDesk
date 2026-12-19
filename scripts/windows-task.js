const path = require('node:path')
const { powershell } = require('../src/platform')
const { root } = require('../src/config')
// Use the signed-in account's interactive token. No password is stored.
function manage(action, target) {
  const result = powershell(
    `
 $name = $env:MD_TASK
 $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
 $task = Get-ScheduledTask -TaskPath '\\' -TaskName $name -ErrorAction SilentlyContinue
 $marker = "MiniDesk user workspace " + $name
 if ($task -and $task.Description -ne $marker) { throw 'Unrelated task with same name' }
 if ($env:MD_ACTION -eq 'autostart') {
   if ($task) { Stop-ScheduledTask -InputObject $task }
   $run = New-ScheduledTaskAction -Execute $env:MD_NODE -Argument $env:MD_ARGS -WorkingDirectory $env:MD_ROOT
   $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
   $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
   $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)
   $task = Register-ScheduledTask -TaskName $name -Action $run -Trigger $trigger -Principal $principal -Settings $settings -Description $marker -Force
   Start-ScheduledTask -InputObject $task
 } elseif (!$task) {
   if ($env:MD_ACTION -eq 'restart') { throw 'Run npm run autostart first' }
   'Not installed'
 } elseif ($env:MD_ACTION -eq 'status') {
   $task.State
 } else {
   Stop-ScheduledTask -InputObject $task
   if ($env:MD_ACTION -eq 'uninstall') { Unregister-ScheduledTask -InputObject $task -Confirm:$false }
   if ($env:MD_ACTION -eq 'restart') { Start-ScheduledTask -InputObject $task }
 }`,
    {
      MD_TASK: target.socket,
      MD_ACTION: action,
      MD_NODE: process.execPath,
      MD_ROOT: root,
      MD_ARGS: '"' + path.join(root, 'server.js') + '" --home "' + target.dir + '"',
    }
  )
  console.log(target.socket, result || '已提交给 Windows 任务计划程序')
}
module.exports = { manage }
