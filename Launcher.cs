using System;
using System.IO;
using System.Reflection;
using System.Diagnostics;
using System.IO.Compression;
using System.Windows.Forms;
using System.Threading;

internal static class Launcher {
    const string Version = "3.0.0-beta.6";
    [STAThread]
    static void Main() {
        try {
            var here=Assembly.GetExecutingAssembly().Location;
            var root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"LocalDesk");
            var folder=Path.Combine(root,"app-"+Version,"LocalDesk");
            var exe=Path.Combine(folder,"LocalDesk.exe");
            using(var gate=new Mutex(false,@"Local\LocalDeskInstall-"+Version)){
                try { if(!gate.WaitOne(30000))throw new IOException(); }
                catch(AbandonedMutexException){}
                try {
                    if(!File.Exists(exe)){
                        Directory.CreateDirectory(root);
                        var temp=Path.Combine(root,Guid.NewGuid().ToString("N"));
                        Directory.CreateDirectory(temp);
                        using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("payload"))
                        using(var zip=new ZipArchive(stream,ZipArchiveMode.Read))
                            zip.ExtractToDirectory(temp);
                        File.Copy(here,Path.Combine(temp,"LocalDesk","LocalDesk.exe"));
                        Directory.Move(temp,Path.GetDirectoryName(folder));
                    }
                    var desktop=Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                    if(Directory.GetFiles(desktop,"LocalDesk*.lnk").Length==0 || File.Exists(Path.Combine(desktop,"LocalDesk.lnk"))){
                        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
                        dynamic link=shell.CreateShortcut(Path.Combine(desktop,"LocalDesk.lnk"));
                        if (String.IsNullOrEmpty(link.TargetPath) || ((string)link.TargetPath).StartsWith(root+Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) { link.TargetPath=exe;link.WorkingDirectory=folder;link.IconLocation=exe+",0";link.Save(); }
                    }
                }finally{gate.ReleaseMutex();}
            }
            var start=new ProcessStartInfo(Path.Combine(folder,"runtime","pythonw.exe"),"-B preview.py");
            start.WorkingDirectory=folder;start.UseShellExecute=false;start.CreateNoWindow=true;
            using(var proc=Process.Start(start)){
                if(proc.WaitForExit(2200) && proc.ExitCode!=0)
                    MessageBox.Show("工作台未能启动。请检查是否已有旧版本正在运行，或从解压包运行 LocalDesk.cmd 查看原因。","LocalDesk");
            }
        }catch(Exception e){
            MessageBox.Show("无法启动 LocalDesk。请检查安装目录权限或改用便携版。\n"+e.Message,"LocalDesk");
        }
    }
}
