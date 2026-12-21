const path = require('node:path')
const { powershell } = require('../src/platform.cts')
const { root } = require('../src/config.cts')
// Use the signed-in account's interactive token. No password is stored.
function manage(action, target) {
  const result = powershell(
    `
 $name = $env:MD_TASK
 $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
 $task = Get-ScheduledTask -TaskPath '\\' -TaskName $name -ErrorAction SilentlyContinue
 $marker = "MiniDesk user workspace " + $name
 if ($task -and $task.Description -ne $marker) { throw 'Unrelated task with same name' }
 # Stop-ScheduledTask can return while the old process is still releasing the port.
 if ($task -and $env:MD_ACTION -ne 'status' -and $task.State -in @('Running','Queued')) {
   Stop-ScheduledTask -InputObject $task
   $deadline = (Get-Date).AddSeconds(10)
   do {
     Start-Sleep -Milliseconds 200
     $task = Get-ScheduledTask -TaskPath '\\' -TaskName $name
     if ((Get-Date) -gt $deadline) { throw 'Timed out stopping MiniDesk' }
   } while ($task.State -in @('Running','Queued'))
 }
 if ($env:MD_ACTION -eq 'autostart') {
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
