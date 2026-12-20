"""Windows deny ACE for LocalDesk's restricted assistant tokens only."""

import os, sys, subprocess
from pathlib import Path

# Synthetic restricted group, shared by the guard and its child processes.
SID = "S-1-5-21-1307139725-2239872367-2498071052-51021"
ROOT = Path(
    os.environ.get("LOCALDESK_HOME")
    or Path.home() / "Documents/LocalDesk-Private/projects-v1"
).absolute()


def command(args):
    return [sys.executable, "-I", "-B", str(Path(__file__).resolve()), str(ROOT), *args]


def protect():
    import win32security as sec

    if ROOT.is_symlink() or ROOT.is_junction():
        raise ValueError("预览数据目录不能是链接")
    acl = sec.GetFileSecurity(
        str(ROOT), sec.DACL_SECURITY_INFORMATION
    ).GetSecurityDescriptorDacl()
    if not any(
        sec.ConvertSidToStringSid(acl.GetAce(i)[2]) == SID and acl.GetAce(i)[0][0] == 1
        for i in range(acl.GetAceCount())
    ):
        protected = sec.ACL()
        protected.AddAccessDeniedAceEx(
            sec.ACL_REVISION, 3, 0x1F01FF, sec.ConvertStringSidToSid(SID)
        )
        for i in range(acl.GetAceCount()):
            (kind, flags), mask, sid = acl.GetAce(i)
            if flags & 16:
                continue
            if kind not in (0, 1):
                raise ValueError("预览目录权限不兼容")
            add = (
                protected.AddAccessAllowedAceEx
                if kind == 0
                else protected.AddAccessDeniedAceEx
            )
            add(sec.ACL_REVISION, flags, mask, sid)
        sec.SetNamedSecurityInfo(
            str(ROOT),
            sec.SE_FILE_OBJECT,
            sec.DACL_SECURITY_INFORMATION,
            None,
            None,
            protected,
            None,
        )
    target = ROOT / "server.json"
    if not target.exists():
        target = ROOT / "guard.check"
        target.touch()
    check = 'import sys\ntry:open(sys.argv[1],"rb")\nexcept PermissionError:sys.exit(0)\nsys.exit(9)'
    targets = [target] + [
        ROOT / name for name in ("projects.json",) if (ROOT / name).exists()
    ]
    for file in targets:
        verify(file, check)


def verify(target, check):
    result = subprocess.run(
        command([sys.executable, "-I", "-S", "-c", check, target]),
        cwd=os.environ["SystemRoot"],
        stdin=subprocess.DEVNULL,
        capture_output=True,
        creationflags=subprocess.CREATE_NO_WINDOW,
        timeout=12,
    )
    if result.returncode:
        raise ValueError("Windows 目录隔离未通过，禁止启动")


def launch(root, args):
    import win32api as api, win32security as sec, win32process as proc, win32job as job, win32event

    user = sec.OpenProcessToken(
        api.GetCurrentProcess(),
        sec.TOKEN_DUPLICATE | sec.TOKEN_QUERY | sec.TOKEN_ASSIGN_PRIMARY,
    )
    # Keep interactive logon and runtime access while marking this token for the deny ACE.
    groups = [sec.GetTokenInformation(user, sec.TokenUser)[0]]
    groups.extend(
        sec.ConvertStringSidToSid(s)
        for s in (SID, "S-1-5-32-545", "S-1-1-0", "S-1-5-11")
    )
    groups.extend(
        s
        for s, a in sec.GetTokenInformation(user, sec.TokenGroups)
        if a & 4 and s not in groups
    )
    token = sec.CreateRestrictedToken(user, 0, [], [], [(s, 0) for s in groups])
    # Fail closed even if the directory was replaced after the server started.
    sec.ImpersonateLoggedOnUser(token)
    try:
        for target in (root, root / "server.json", root / "projects.json"):
            try:
                if target == root:
                    os.listdir(target)
                else:
                    with target.open("rb"):
                        pass
            except PermissionError:
                continue
            except FileNotFoundError:
                if target != root:
                    continue
                raise
            raise PermissionError("预览数据可被助手读取，已阻止执行")
    finally:
        sec.RevertToSelf()
    scope = job.CreateJobObject(None, "")
    info = job.QueryInformationJobObject(scope, job.JobObjectExtendedLimitInformation)
    info["BasicLimitInformation"][
        "LimitFlags"
    ] |= job.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    job.SetInformationJobObject(scope, job.JobObjectExtendedLimitInformation, info)
    si = proc.STARTUPINFO()
    si.dwFlags = 256
    si.hStdInput, si.hStdOutput, si.hStdError = [
        api.GetStdHandle(n) for n in (-10, -11, -12)
    ]
    for h in (si.hStdInput, si.hStdOutput, si.hStdError):
        api.SetHandleInformation(h, 1, 1)
    process, thread, *_ = proc.CreateProcessAsUser(
        token,
        args[0],
        subprocess.list2cmdline(args),
        None,
        None,
        True,
        0x08000004,
        None,
        None,
        si,
    )
    try:
        job.AssignProcessToJobObject(scope, process)
        proc.ResumeThread(thread)
    except Exception:
        proc.TerminateProcess(process, 1)
        raise
    win32event.WaitForSingleObject(process, -1)
    return proc.GetExitCodeProcess(process)


if __name__ == "__main__":
    sys.exit(launch(Path(sys.argv[1]), sys.argv[2:]))
