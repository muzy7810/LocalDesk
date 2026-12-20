# Called by LocalDesk in a dedicated Windows PowerShell process.
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$req = ConvertFrom-Json $env:LOCALDESK_TASK
function Find-Controls($container, $kind, $name) {
    $condition = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::$kind)
    $container.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition) | Where-Object {
        !$name -or $_.Current.Name -ceq $name
    }
}
function Single-Control($container, $kind, $name) {
    $items = @(Find-Controls $container $kind $name)
    if ($items.Count -ne 1) { throw 'unavailable' }
    $items[0]
}
function Select-Control($item) {
    $pattern = $item.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
    if (!$pattern.Current.IsSelected) { $pattern.Select(); Start-Sleep -Milliseconds 400 }
}
function Window-Root($process) {
    $process.Refresh()
    [System.Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
}
function Enable-Buddy {
    for ($i=0;$i -lt 3;$i++) {
        $windows = @(Get-Process WorkBuddy -ErrorAction SilentlyContinue | Where-Object {
            $_.MainWindowTitle -eq 'WorkBuddy' -and $_.MainWindowHandle -ne 0
    })
        if ($windows.Count -eq 1) {
            $root = Window-Root $windows[0]
            if (@(Find-Controls $root TabItem '定时任务').Count -eq 1) { break }
        }
        Start-Sleep -Milliseconds 450
    }
    if ($windows.Count -ne 1) {return 'closed'}
    Select-Control (Single-Control $root TabItem '定时任务')
    $radio = @(Find-Controls $root RadioButton '定时任务')
    if ($radio.Count -eq 1) { Select-Control $radio[0] }
    $all = @(Find-Controls $root TabItem '' | Where-Object {$_.Current.Name -match '^全部\s*\(\d+\)$'})
    if ($all.Count -eq 1) {Select-Control $all[0]}
    $label = Single-Control $root Text $req.name
    $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
    $card = $walker.GetParent($walker.GetParent($label))
    $match = @(Find-Controls $card Text '' | Where-Object {
        ($_.Current.Name -replace '\s','') -ceq ($req.description -replace '\s','')
    })
    if ($match.Count -ne 1) {return 'unknown'}
    $labels=if($req.enable){@('开启任务','启用任务')}else{@('关闭任务','暂停任务','停用任务')}
    $found=@(Find-Controls $card Button ''|Where-Object {$labels -contains $_.Current.Name})
    if($found.Count -ne 1){return 'unknown'}
    $button=$found[0]
    if (!$button.Current.IsEnabled) { return 'unknown' }
    $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
    'requested'
}
try { ConvertTo-Json -InputObject (Enable-Buddy) -Compress } catch { '"unknown"' }
