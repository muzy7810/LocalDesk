"""Query selected schedules. A confirmed WorkBuddy resume also verifies the task description."""

import json
import os
import re
import sqlite3
import time
import subprocess
from pathlib import Path
from datetime import datetime
from contextlib import closing
from storage import need, now

KINDS = ('windows', 'workbuddy')
SCHEDULER = r"""
$s=New-Object -ComObject Schedule.Service
$s.Connect()
$id=$env:LOCALDESK_TASK
if (!$id) {
  ConvertTo-Json -Compress -InputObject @($s.GetFolder('\').GetTasks(0) | ForEach-Object { @{name=$_.Name; target=$_.Path} })
  exit
}
$i=$id.LastIndexOf('\')
$t=$s.GetFolder($id.Substring(0,$i+1)).GetTask($id.Substring($i+1))
function Stamp($date) { if ($date.Year -gt 1900) { ([datetimeoffset]$date).ToString('o') } }
@{target=$t.Path; enabled=$t.Enabled; state=[int]$t.State; last=Stamp $t.LastRunTime; next=Stamp $t.NextRunTime; code=$t.LastTaskResult} | ConvertTo-Json -Compress
"""
FILE_PICKER = r'''
Add-Type -AssemblyName System.Windows.Forms
$dialog=New-Object System.Windows.Forms.OpenFileDialog
$dialog.Filter='Documents|*.md;*.txt;*.pdf;*.docx;*.xlsx;*.pptx;*.png;*.jpg;*.jpeg;*.csv;*.webp'
if ($dialog.ShowDialog() -eq 'OK') { ConvertTo-Json -InputObject $dialog.FileName } else { '""' }
'''
PICKER = r"""
Add-Type -AssemblyName System.Windows.Forms
$dialog=New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.ShowNewFolderButton=$false
if ($dialog.ShowDialog() -eq 'OK') { ConvertTo-Json -InputObject $dialog.SelectedPath } else { '""' }
"""


def powershell(script, target='', timeout=10):
    exe = Path(os.environ.get('SystemRoot', '')) / 'System32/WindowsPowerShell/v1.0/powershell.exe'
    need(
        os.name == 'nt' and exe.is_absolute() and exe.is_file(),
        '此功能需要 Windows PowerShell，可手动填写路径或计划',
    )
    try:
        r = subprocess.run(
            [
                str(exe),
                '-NoProfile',
                '-NonInteractive',
                '-STA',
                '-Command',
                "$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);\n"
                + script,
            ],
            env=os.environ | {'LOCALDESK_TASK': target},
            capture_output=True,
            timeout=timeout,
            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
        )
    except subprocess.TimeoutExpired:
        raise ValueError('Windows 查询超时，请稍后重试') from None
    need(not r.returncode, 'Windows 无法读取，请检查权限、任务路径或系统组件')
    return json.loads(r.stdout)


def desktop_action(**args):
    script = Path(__file__).with_name("desktop.ps1").read_text(encoding="utf8")
    return powershell(script, json.dumps(args, ensure_ascii=False), timeout=25)


def validate_target(kind, target):
    need(kind in KINDS and isinstance(target, str) and 0 < len(target) <= 512, '请选择本地计划')
    if kind == 'windows':
        need(re.fullmatch(r'(?:\\[^\\/\x00-\x1f]+)+', target), '请填写以反斜杠开头的任务路径')
    else:
        need(re.fullmatch('[a-zA-Z0-9_-]+', target), '请从 WorkBuddy 列表选择任务')


def workbuddy(target):
    path = Path.home() / '.workbuddy/workbuddy.db'
    need(path.is_file(), '未找到 WorkBuddy 数据，请在原工具中核对')
    try:
        with closing(sqlite3.connect(path.as_uri() + '?mode=ro', uri=True, timeout=2)) as db:
            db.execute('PRAGMA query_only=ON')
            db.execute('BEGIN')
            if not target:
                return [
                    dict(target=k, name=n)
                    for k, n in db.execute(
                        'SELECT id,name FROM automations WHERE deleted_at IS NULL ORDER BY name'
                    )
                ]
            row = db.execute(
                'SELECT id,status FROM automations WHERE id=? AND deleted_at IS NULL', (target,)
            ).fetchone()
            need(row and row[1] in ('PAUSED', 'ACTIVE'), 'WorkBuddy 任务已移除或状态未知')
            runs = db.execute(
                """SELECT thread_id,created_at,result_success,failure_code,reason_code
                FROM automation_runs WHERE automation_id=? ORDER BY created_at DESC LIMIT 30""",
                (target,),
            ).fetchall()
            return dict(target=row[0], state=row[1], runs=runs)
    except sqlite3.Error:
        raise ValueError('WorkBuddy 数据库忙或版本不兼容，请到原工具查看') from None


def buddy_overdue():
    db = Path.home() / '.workbuddy/workbuddy.db'
    with closing(sqlite3.connect(db.as_uri() + '?mode=ro', uri=True, timeout=1)) as conn:
        return bool(
            conn.execute(
                "SELECT 1 FROM automations WHERE deleted_at IS NULL AND status='ACTIVE' AND next_run_at<=? LIMIT 1",
                (int(time.time() * 1000),),
            ).fetchone()
        )


def buddy_identity(target):
    path = Path.home() / '.workbuddy/workbuddy.db'
    with closing(sqlite3.connect(path.as_uri() + '?mode=ro', uri=True, timeout=1)) as db:
        row = db.execute(
            """SELECT name,prompt,updated_at FROM automations WHERE deleted_at IS NULL
            AND id=? AND status='PAUSED' AND name IN
            (SELECT name FROM automations WHERE deleted_at IS NULL GROUP BY name HAVING count(*)=1)""",
            (target,),
        ).fetchone()
        need(row and row[1].strip(), '任务已变化、重名或缺少说明，请刷新')
        return row


WIN_TASK = (
    SCHEDULER.split('function Stamp')[0]
    + r"""
if ($t.Enabled -or $t.Path -ne $id) { throw 'changed' }
$sha=[Security.Cryptography.SHA256]::Create()
$hash=[BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($t.Xml)))
"""
)
WIN_READ = WIN_TASK + 'ConvertTo-Json -InputObject $hash'


def resume_identity(kind, target):
    validate_target(kind, target)
    if kind == 'workbuddy':
        return buddy_identity(target)
    return powershell(WIN_READ, target)


def resume_schedule(kind, target, expected):
    need(resume_identity(kind, target) == expected, '任务已变化，请刷新')
    if kind == 'windows':
        need(re.fullmatch('[0-9A-F-]{95}', expected), '任务版本无法核对')
        powershell(
            WIN_TASK + "if ($hash -ne '" + expected + "') {throw 'changed'}\n$t.Enabled=$true\n'1'",
            target,
        )
        return
    result = desktop_action(op='enable', name=expected[0], description=expected[1])
    need(result != 'closed', 'WorkBuddy 未在运行，未更改计划。请先确认打开应用是否会补跑其他任务。')
    need(result == 'requested', '无法核对原应用的任务开关，请刷新核实，不要重复操作')
    for _ in range(16):
        if workbuddy(target)['state'] == 'ACTIVE':
            return
        time.sleep(0.25)
    raise ValueError('尚未收到开启回执，请刷新核实，不要重复操作')


def read(kind, target=''):
    need(kind in KINDS, '不支持此来源')
    if target:
        validate_target(kind, target)
    return powershell(SCHEDULER, target) if kind == 'windows' else workbuddy(target)


def interpret(kind, target, raw):
    validate_target(kind, target)
    need(raw['target'] == target, '任务身份不匹配')
    runs = []
    if kind == 'windows':
        need(type(raw['enabled']) is bool and raw['state'] in (1, 2, 3, 4), 'Windows 计划状态未知')
        state = '已启用' if raw['enabled'] else '已停用'
        if raw['state'] == 4:
            state += ' · 运行中'
        if raw['state'] == 2:
            state += ' · 排队中'
        if raw['last']:
            need(
                datetime.fromisoformat(raw['last']).tzinfo and type(raw['code']) is int,
                'Windows 回执无效',
            )
            code = raw['code']
            result = {0: 'success', 267009: 'in_progress', 267010: 'unknown', 267014: 'cancelled'}.get(
                code, 'unknown' if 267008 <= code <= 267020 else 'failure'
            )
            if raw['state'] in (2, 4):
                result = 'in_progress' if raw['state'] == 4 else 'queued'
            runs.append(dict(created_at=raw['last'], conclusion=result, event='返回码 ' + str(code)))
        if raw['next']:
            need(datetime.fromisoformat(raw['next']).tzinfo, '下次运行时间无效')
    else:
        state = {'PAUSED': '已暂停', 'ACTIVE': '已启用'}[raw['state']]
        for rid, ms, success, failure, reason in raw['runs']:
            need(rid and type(ms) is int and ms > 0, 'WorkBuddy 缺少运行标识或时间')
            result = 'unknown'
            if reason == 'interrupted':
                result = 'cancelled'
            elif failure or success == 0:
                result = 'failure'
            elif success == 1 and not reason:
                result = 'success'
            runs.append(
                dict(
                    id=rid,
                    created_at=datetime.fromtimestamp(ms / 1000).astimezone().isoformat(),
                    conclusion=result,
                    event=failure or reason or 'WorkBuddy 运行记录',
                )
            )
    return dict(previous=state, runs=runs, recent=len(runs), next=raw.get('next'))


def fetch(plan):
    kind, target = plan['source'], plan['target']
    validate_target(kind, target)
    raw = read(kind, target)
    interpret(kind, target, raw)
    return dict(kind=kind, raw=raw, checked=now())
