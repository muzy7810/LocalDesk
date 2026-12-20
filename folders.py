from pathlib import Path
from storage import need
import json, subprocess, os

PICKER = r"""
Add-Type -AssemblyName System.Windows.Forms
$dialog=New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.ShowNewFolderButton=$false
if ($dialog.ShowDialog() -eq 'OK') { ConvertTo-Json -InputObject $dialog.SelectedPath } else { '""' }
"""


def powershell(script, target="", timeout=10):
    exe = (
        Path(os.environ.get("SystemRoot", ""))
        / "System32/WindowsPowerShell/v1.0/powershell.exe"
    )
    need(
        os.name == "nt" and exe.is_absolute() and exe.is_file(),
        "此功能需要 Windows PowerShell，可手动填写路径",
    )
    try:
        r = subprocess.run(
            [
                str(exe),
                "-NoProfile",
                "-NonInteractive",
                "-STA",
                "-Command",
                "$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);\n"
                + script,
            ],
            env=os.environ | {"LOCALDESK_TASK": target},
            capture_output=True,
            timeout=timeout,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except subprocess.TimeoutExpired:
        raise ValueError("Windows 查询超时，请稍后重试") from None
    need(not r.returncode, "Windows 无法读取，请检查权限和系统组件")
    return json.loads(r.stdout)
