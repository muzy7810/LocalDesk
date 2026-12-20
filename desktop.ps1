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
function Open-Session {
    for ($i=0; $i -lt 30; $i++) {
        $w = @(Get-Process 'DeepSeek Harness' -ErrorAction SilentlyContinue | Where-Object {
            $_.MainWindowHandle -ne 0 -and $_.Path -eq $req.exe
        })
        if ($w.Count -eq 1) {
            $root = Window-Root $w[0]
            if (@(Find-Controls $root Button '搜索会话').Count -eq 1) { break }
        }
        Start-Sleep -Milliseconds 330
    }
    $search = Single-Control $root Button '搜索会话'
    $exp = $search.GetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern)
    if ($exp.Current.ExpandCollapseState -ne [System.Windows.Automation.ExpandCollapseState]::Collapsed) { return 'busy' }
    $exp.Expand()
    Start-Sleep -Milliseconds 230
    $edit = (Single-Control $root Edit '搜索会话名称').GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    if ($edit.Current.Value) {return 'busy'}
    $edit.SetValue($req.title)
    try {
        for ($n=0; $n -lt 12; $n++) {
            Start-Sleep -Milliseconds 240
            $tree = @(Find-Controls $root Tree '搜索结果')
            if ($tree.Count -ne 1) {continue}
            $hits = @(Find-Controls $tree[0] TreeItem '' | Where-Object {
                $_.Current.Name -ceq $req.title -or $_.Current.Name.StartsWith($req.title + ' ')
            })
            if ($hits.Count -ne 1 -or $edit.Current.Value -cne $req.title) {continue}
            Select-Control $hits[0]
            for ($j=0; $j -lt 12; $j++){
                $w[0].Refresh()
                if ($w[0].MainWindowTitle -ceq ($req.title + ' — DeepSeek Harness')) {return 'opened'}
                Start-Sleep -Milliseconds 180
            }
            return 'unknown'
        }
    } finally {
        try {
            if ($edit.Current.Value -ceq $req.title) { $edit.SetValue(''); $exp.Collapse() }
        } catch {}
    }
    'missing'
}

function Enable-Buddy {
    for ($i=0;$i -lt 24;$i++) {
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
    $button = Single-Control $card Button '开启任务'
    if (!$button.Current.IsEnabled) { return 'unknown' }
    $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
    'requested'
}
try {
    if ($req.op -eq 'dsh') { $result = Open-Session }
    elseif ($req.op -eq 'enable') { $result = Enable-Buddy }
    else { throw 'action' }
    ConvertTo-Json -InputObject $result -Compress
} catch { '"unknown"' }
