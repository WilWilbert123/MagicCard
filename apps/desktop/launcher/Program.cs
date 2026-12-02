using System.Diagnostics;
using System.Net.Http;
using System.Windows.Forms;

namespace MagicCardDesktop;

internal static class Program
{
    private const int WebPort = 3456;
    private const int AgentPort = 7125;

    [STAThread]
    static void Main()
    {
        ApplicationConfiguration.Initialize();

        using var mutex = new Mutex(true, "MagicCardEnterpriseDesktopSingletonMutex", out bool createdNew);
        if (!createdNew)
        {
            // Already running - open/focus the app window immediately
            LaunchAppWindow($"http://127.0.0.1:{WebPort}/hr/login");
            return;
        }

        var baseDir = AppContext.BaseDirectory;
        var dataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            "MagicCard"
        );
        Directory.CreateDirectory(dataDir);

        // 1. First-run pre-seeded Supabase SQLite snapshot & local uploads
        CopySeedDataIfFirstRun(baseDir, dataDir);

        Process? agentProc = null;
        Process? webProc = null;

        try
        {
            // 2. Start KioskAgent.exe if not already listening on 7125
            if (!IsHttpReady($"http://127.0.0.1:{AgentPort}/health", 600))
            {
                var agentExe = Path.Combine(baseDir, "kiosk-agent", "KioskAgent.exe");
                if (File.Exists(agentExe))
                {
                    agentProc = Process.Start(new ProcessStartInfo
                    {
                        FileName = agentExe,
                        WorkingDirectory = Path.GetDirectoryName(agentExe)!,
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        WindowStyle = ProcessWindowStyle.Hidden,
                    });
                }
            }

            // 3. Start bundled Next.js standalone server on 127.0.0.1:3456
            if (!IsHttpReady($"http://127.0.0.1:{WebPort}/api/sync", 600))
            {
                var nodeExe = Path.Combine(baseDir, "node", "node.exe");
                var webRoot = Path.Combine(baseDir, "web-server");
                var serverJs = Path.Combine(webRoot, "apps", "web", "server.js");
                if (!File.Exists(serverJs))
                {
                    serverJs = Path.Combine(webRoot, "server.js");
                }

                if (!File.Exists(nodeExe) || !File.Exists(serverJs))
                {
                    MessageBox.Show(
                        $"MagicCard installation files are missing.\nExpected:\n{nodeExe}\n{serverJs}",
                        "MagicCard ID System",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return;
                }

                var psi = new ProcessStartInfo
                {
                    FileName = nodeExe,
                    Arguments = $"\"{serverJs}\"",
                    WorkingDirectory = Path.GetDirectoryName(serverJs)!,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden,
                };

                // Load optional cloud sync .env.local so realtime Supabase sync works whenever online
                LoadEnvIntoProcess(Path.Combine(webRoot, ".env.local"), psi);
                LoadEnvIntoProcess(Path.Combine(dataDir, "cloud-sync.env"), psi);

                psi.Environment["NODE_ENV"] = "production";
                psi.Environment["PORT"] = WebPort.ToString();
                psi.Environment["HOSTNAME"] = "127.0.0.1";
                psi.Environment["MAGICCARD_OFFLINE_MODE"] = "true";
                psi.Environment["MAGICCARD_DATA_DIR"] = dataDir;

                webProc = Process.Start(psi);

                // Wait up to 25 seconds for local Next.js server to boot
                var ready = WaitForHttp($"http://127.0.0.1:{WebPort}/api/sync", 25000);
                if (!ready)
                {
                    MessageBox.Show(
                        "MagicCard local server took too long to start. Please try launching again.",
                        "MagicCard ID System",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Warning
                    );
                    return;
                }
            }

            // 4. Open dedicated desktop app window (no address bar / no tabs) and wait until closed
            var appProc = LaunchAppWindow($"http://127.0.0.1:{WebPort}/hr/login");
            if (appProc != null)
            {
                appProc.WaitForExit();
            }
        }
        finally
        {
            TryKill(webProc);
            TryKill(agentProc);
        }
    }

    private static void CopySeedDataIfFirstRun(string baseDir, string dataDir)
    {
        try
        {
            var seedDir = Path.Combine(baseDir, "seed-data");
            var seedDb = Path.Combine(seedDir, "magiccard.db");
            var targetDb = Path.Combine(dataDir, "magiccard.db");

            if (File.Exists(seedDb) && !File.Exists(targetDb))
            {
                File.Copy(seedDb, targetDb, overwrite: false);
            }

            var seedUploads = Path.Combine(seedDir, "uploads");
            var targetUploads = Path.Combine(dataDir, "uploads");
            if (Directory.Exists(seedUploads))
            {
                CopyDirectoryMissingOnly(seedUploads, targetUploads);
            }
        }
        catch
        {
            // Non-fatal: sqliteDb.ts will auto-initialize if needed
        }
    }

    private static void CopyDirectoryMissingOnly(string sourceDir, string destDir)
    {
        Directory.CreateDirectory(destDir);
        foreach (var file in Directory.GetFiles(sourceDir))
        {
            var destFile = Path.Combine(destDir, Path.GetFileName(file));
            if (!File.Exists(destFile))
            {
                File.Copy(file, destFile, overwrite: false);
            }
        }
        foreach (var dir in Directory.GetDirectories(sourceDir))
        {
            CopyDirectoryMissingOnly(dir, Path.Combine(destDir, Path.GetFileName(dir)));
        }
    }

    private static void LoadEnvIntoProcess(string envPath, ProcessStartInfo psi)
    {
        if (!File.Exists(envPath)) return;
        foreach (var rawLine in File.ReadAllLines(envPath))
        {
            var line = rawLine.Trim();
            if (string.IsNullOrEmpty(line) || line.StartsWith('#')) continue;
            var eq = line.IndexOf('=');
            if (eq <= 0) continue;
            var key = line[..eq].Trim();
            var val = line[(eq + 1)..].Trim().Trim('"', '\'');
            if (!string.IsNullOrEmpty(key))
            {
                psi.Environment[key] = val;
            }
        }
    }

    private static bool IsHttpReady(string url, int timeoutMs)
    {
        try
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromMilliseconds(timeoutMs) };
            using var res = client.GetAsync(url).GetAwaiter().GetResult();
            return (int)res.StatusCode >= 200 && (int)res.StatusCode < 500;
        }
        catch
        {
            return false;
        }
    }

    private static bool WaitForHttp(string url, int maxWaitMs)
    {
        var sw = Stopwatch.StartNew();
        while (sw.ElapsedMilliseconds < maxWaitMs)
        {
            if (IsHttpReady(url, 1000)) return true;
            Thread.Sleep(300);
        }
        return false;
    }

    private static Process? LaunchAppWindow(string url)
    {
        var profileDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "MagicCard",
            "DesktopProfile"
        );
        Directory.CreateDirectory(profileDir);

        string[] candidates =
        {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Google\Chrome\Application\chrome.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Google\Chrome\Application\chrome.exe"),
        };

        foreach (var browser in candidates)
        {
            if (File.Exists(browser))
            {
                return Process.Start(new ProcessStartInfo
                {
                    FileName = browser,
                    Arguments = $"--app=\"{url}\" --user-data-dir=\"{profileDir}\" --window-size=1360,860 --no-first-run --disable-features=Translate",
                    UseShellExecute = false,
                });
            }
        }

        // Fallback to system default browser
        return Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
    }

    private static void TryKill(Process? proc)
    {
        try
        {
            if (proc != null && !proc.HasExited)
            {
                proc.Kill(entireProcessTree: true);
            }
        }
        catch { }
    }
}
