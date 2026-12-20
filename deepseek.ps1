$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Security
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
function Controls($pattern){
    $root.FindAll(4,[System.Windows.Automation.Condition]::TrueCondition) | Where-Object {$_.Current.Name -match $pattern}
}
function Click-Control($button){
    $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
    Start-Sleep -Milliseconds 500
}
function Draft-Field {
    $edits=@(Controls '^描述你想要构建的内容')
    if ($edits.Count -ne 1){throw '请打开 DeepSeek 新会话'}
    $edits[0].GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
}
function New-Chat {
    if (!(Controls '^描述你想要构建的内容')){
        if(Controls '^停止生成$'){throw 'DeepSeek 正忙'}
        $new=@(Controls '^新建会话$')
        Click-Control $new[0]
    }
    if(Controls '^标准模式$'){
        (Controls '^标准模式$').GetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern).Expand()
        Start-Sleep -Milliseconds 350
        Click-Control (Controls '^聊天模式 .*不读写文件')
    }
    if (!(Controls '^聊天模式$')){throw '无法确认聊天模式'}
}
$exe="$env:LOCALAPPDATA\Programs\DeepSeek Harness\DeepSeek Harness.exe"
function Connect-Desk {
    $windows=@(Get-Process 'DeepSeek Harness' -ErrorAction SilentlyContinue|Where-Object {$_.MainWindowHandle -ne 0 -and $_.Path -eq $exe})
    if($windows.Count -eq 1){return [System.Windows.Automation.AutomationElement]::FromHandle($windows[0].MainWindowHandle)}
}
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class DeskType{
 [StructLayout(LayoutKind.Explicit,Size=40)] public struct Key{
 [FieldOffset(0)]public uint type;
 [FieldOffset(8)]public ushort vk;
 [FieldOffset(10)]public ushort scan;
 [FieldOffset(12)]public uint flags;
 }
 [DllImport("user32.dll")]static extern uint SendInput(uint n,Key[] keys,int size);
 [DllImport("user32.dll")]static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);
 public static void Type(int hwnd,string s){
 var keys=new Key[4+2*s.Length];
 keys[0]=new Key{type=1,vk=17};keys[1]=new Key{type=1,vk=65};keys[2]=new Key{type=1,vk=65,flags=2};keys[3]=new Key{type=1,vk=17,flags=2};
 int i=4;foreach(char c in s){keys[i++]=new Key{type=1,scan=c,flags=4};keys[i++]=new Key{type=1,scan=c,flags=6};}
 if(GetForegroundWindow().ToInt64()!=hwnd||SendInput((uint)i,keys,40)!=i)throw new Exception("Focus changed");
 }
}
"@

function Write-DeskInput($value){
    $edit=Controls '^描述你想要构建的内容'
    [void][DeskType]::SetForegroundWindow($root.Current.NativeWindowHandle)
    $edit.SetFocus()
    Start-Sleep -Milliseconds 250
    if(!$edit.Current.HasKeyboardFocus){throw '编辑框未聚焦'}
    $edit.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern).DocumentRange.Select()
    [DeskType]::Type($root.Current.NativeWindowHandle,$value)
}

$root=Connect-Desk
if(!$root){
    Start-Process 'dsh://open' -WindowStyle Hidden
    for($i=0;$i -lt 24 -and !$root;$i++){Start-Sleep -Milliseconds 500;$root=Connect-Desk}
}
if(!$root){throw '未找到唯一 DeepSeek 窗口'}
for($i=0;$i -lt 24 -and !(Controls '^新建会话$');$i++){Start-Sleep -Milliseconds 400}
New-Chat
$field=Draft-Field
$before=$field.Current.Value
$backup="$env:LOCALAPPDATA\LocalDesk\preview-draft.bin"
if(Test-Path $backup){throw '上次草稿尚未恢复'}
if($before.Length -gt 500 -or $before -match '[\r\n\uFFFC]' -or (Controls '移除附件|删除附件|移除文件')){throw '当前有未完成的草稿或附件'}
$task=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::ReadLine()))
if(!$task){throw '空任务'}
if($before){
    $encrypted=[Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($before),$null,'CurrentUser')
    [IO.File]::WriteAllBytes($backup,$encrypted)
}
try{
    Write-DeskInput $task
    for($i=0;$i -lt 35 -and (Draft-Field).Current.Value -cne $task;$i++){Start-Sleep -Milliseconds 250}
    Start-Sleep -Milliseconds 500
    if((Draft-Field).Current.Value -cne $task -or !(Controls '^聊天模式$')){throw '输入校验失败'}
    if($task -eq 'LocalDesk draft test'){return}
    $send=@(Controls '^发送消息$')
    if($send.Count -ne 1 -or !$send[0].Current.IsEnabled){throw '发送不可用'}
    Click-Control $send[0]
    for($i=0;$i -lt 100;$i++){
        Start-Sleep -Milliseconds 700
        $nodes=$root.FindAll(4,[System.Windows.Automation.Condition]::TrueCondition)
        $panel=@($nodes|Where-Object {$_.Current.AutomationId -like 'dsh-session-panel-toggle-session-*'})
        $texts=@($nodes|Where-Object {$_.Current.ControlType.ProgrammaticName -eq 'ControlType.Text'}|ForEach-Object {$_.Current.Name})
        if($panel.Count -eq 1 -and ($texts -ccontains $task) -and ($texts -contains '已完成') -and !(Controls '^停止生成$')){
            $answer=@($texts|Where-Object {$_ -match '^\s*\{.*\}\s*$'})
            if($answer.Count -eq 1){
                @{session=$panel[0].Current.AutomationId;answer=$answer[0];model=(Controls '^选择模型，当前').Current.Name}|ConvertTo-Json -Compress
                return
            }
        }
    }
    throw '未取得匹配结果，勿重复发送'
}finally{
    if($before){
        New-Chat
        $field=Draft-Field
        if(!$field.Current.Value -or $field.Current.Value -ceq $task){Write-DeskInput $before;Start-Sleep -Milliseconds 450}
        if((Draft-Field).Current.Value -ceq $before){Remove-Item -LiteralPath $backup}
        else{throw '草稿已加密保留，未覆盖用户输入'}
    }
}
