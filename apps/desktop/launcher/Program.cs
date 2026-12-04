using System.Diagnostics;
using System.Drawing;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace MagicCardDesktop;

internal static class Program
{
    private const int WebPort = 3456;
    private const int AgentPort = 7125;
    private const string WindowTitle = "Bismac Card";

    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindow(string? lpClassName, string? lpWindowName);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [STAThread]
    static void Main()
    {
        ApplicationConfiguration.Initialize();

        using var mutex = new Mutex(true, "MagicCardEnterpriseDesktopSingletonMutex", out bool createdNew);
        if (!createdNew)
        {
            // Already running: bring the existing native Bismac Card window to the front
            var existingHwnd = FindWindow(null, WindowTitle);
            if (existingHwnd != IntPtr.Zero)
            {
                ShowWindow(existingHwnd, 9); // SW_RESTORE
                SetForegroundWindow(existingHwnd);
            }
            return;
        }

        var baseDir = AppContext.BaseDirectory;
        var dataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            "MagicCard"
        );
        Directory.CreateDirectory(dataDir);

        // 1. First-run pre-seeded SQLite snapshot & local uploads
        CopySeedDataIfFirstRun(baseDir, dataDir);

        using var mainForm = new MainDesktopForm(baseDir, dataDir, WebPort, AgentPort, WindowTitle);
        Application.Run(mainForm);
    }

    internal static void CopySeedDataIfFirstRun(string baseDir, string dataDir)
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

    internal static void LoadEnvIntoProcess(string envPath, ProcessStartInfo psi)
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

    internal static async Task<bool> IsHttpReadyAsync(string url, int timeoutMs)
    {
        try
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromMilliseconds(timeoutMs) };
            using var res = await client.GetAsync(url);
            return (int)res.StatusCode >= 200 && (int)res.StatusCode < 500;
        }
        catch
        {
            return false;
        }
    }

    internal static async Task<bool> WaitForHttpAsync(string url, int maxWaitMs)
    {
        var sw = Stopwatch.StartNew();
        while (sw.ElapsedMilliseconds < maxWaitMs)
        {
            if (await IsHttpReadyAsync(url, 800)) return true;
            await Task.Delay(220);
        }
        return false;
    }

    internal static void TryKill(Process? proc)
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

internal sealed class MainDesktopForm : Form
{
    private readonly string _baseDir;
    private readonly string _dataDir;
    private readonly int _webPort;
    private readonly int _agentPort;
    private readonly WebView2 _webView;
    private readonly Panel _splashPanel;
    private readonly Label _statusLabel;
    private Process? _agentProc;
    private Process? _webProc;
    private bool _initialLoadDone;

    public MainDesktopForm(string baseDir, string dataDir, int webPort, int agentPort, string windowTitle)
    {
        _baseDir = baseDir;
        _dataDir = dataDir;
        _webPort = webPort;
        _agentPort = agentPort;

        Text = windowTitle;
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1360, 860);
        MinimumSize = new Size(1024, 680);
        WindowState = FormWindowState.Maximized;
        BackColor = Color.FromArgb(11, 15, 23); // #0b0f17 — zero white flash

        var icoPath = Path.Combine(baseDir, "app.ico");
        if (File.Exists(icoPath))
        {
            try { Icon = new Icon(icoPath); } catch { }
        }

        // Embedded WebView2 (fills entire native window — zero Edge chrome/tabs/URL bar)
        _webView = new WebView2
        {
            Dock = DockStyle.Fill,
            DefaultBackgroundColor = Color.FromArgb(11, 15, 23),
            Visible = false,
        };
        Controls.Add(_webView);

        // Smooth native dark splash overlay while local Node server & WebView2 boot in parallel
        _splashPanel = new Panel
        {
            Dock = DockStyle.Fill,
            BackColor = Color.FromArgb(11, 15, 23),
        };

        var stack = new TableLayoutPanel
        {
            AutoSize = true,
            ColumnCount = 1,
            RowCount = 3,
            BackColor = Color.Transparent,
        };

        var titleLabel = new Label
        {
            Text = "BISMAC CARD",
            ForeColor = Color.White,
            Font = new Font("Segoe UI", 22f, FontStyle.Bold),
            AutoSize = true,
            Anchor = AnchorStyles.None,
            Margin = new Padding(0, 0, 0, 6),
        };

        var subtitleLabel = new Label
        {
            Text = "Enterprise ID Issuance System (Offline Desktop)",
            ForeColor = Color.FromArgb(148, 163, 184),
            Font = new Font("Segoe UI", 10f, FontStyle.Regular),
            AutoSize = true,
            Anchor = AnchorStyles.None,
            Margin = new Padding(0, 0, 0, 22),
        };

        _statusLabel = new Label
        {
            Text = "Starting local database & application engine...",
            ForeColor = Color.FromArgb(248, 113, 113),
            Font = new Font("Segoe UI", 9.5f, FontStyle.Bold),
            AutoSize = true,
            Anchor = AnchorStyles.None,
        };

        stack.Controls.Add(titleLabel, 0, 0);
        stack.Controls.Add(subtitleLabel, 0, 1);
        stack.Controls.Add(_statusLabel, 0, 2);

        _splashPanel.Controls.Add(stack);
        _splashPanel.Resize += (_, _) =>
        {
            stack.Left = Math.Max(0, (_splashPanel.ClientSize.Width - stack.Width) / 2);
            stack.Top = Math.Max(0, (_splashPanel.ClientSize.Height - stack.Height) / 2);
        };
        Controls.Add(_splashPanel);
        _splashPanel.BringToFront();

        Load += OnFormLoadAsync;
        FormClosed += OnFormClosedCleanup;
    }

    private async void OnFormLoadAsync(object? sender, EventArgs e)
    {
        try
        {
            // Boot local services AND initialize WebView2 in parallel for fast, smooth startup
            var serverTask = StartLocalServicesAsync();
            var webViewTask = InitializeWebView2Async();

            var (serverOk, serverError) = await serverTask;
            if (!serverOk)
            {
                MessageBox.Show(
                    serverError ?? "Bismac Card local server failed to start.",
                    "Bismac Card",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                Close();
                return;
            }

            _statusLabel.Text = "Loading Bismac Card workspace...";
            var webViewOk = await webViewTask;
            var targetUrl = $"http://127.0.0.1:{_webPort}/hr/login";

            if (webViewOk && _webView.CoreWebView2 != null)
            {
                _webView.CoreWebView2.Navigate(targetUrl);
            }
            else
            {
                // Graceful fallback only if WebView2 Runtime is missing on the machine
                MessageBox.Show(
                    "Microsoft Edge WebView2 Runtime is not installed on this PC. Opening in your default browser instead.",
                    "Bismac Card",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information
                );
                Process.Start(new ProcessStartInfo { FileName = targetUrl, UseShellExecute = true });
            }
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                $"Failed to start Bismac Card:\n{ex.Message}",
                "Bismac Card",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
            Close();
        }
    }

    private async Task<(bool Ok, string? Error)> StartLocalServicesAsync()
    {
        // 1. Start KioskAgent.exe if not already listening on 7125
        if (!await Program.IsHttpReadyAsync($"http://127.0.0.1:{_agentPort}/health", 500))
        {
            var agentExe = Path.Combine(_baseDir, "kiosk-agent", "KioskAgent.exe");
            if (File.Exists(agentExe))
            {
                _agentProc = Process.Start(new ProcessStartInfo
                {
                    FileName = agentExe,
                    WorkingDirectory = Path.GetDirectoryName(agentExe)!,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden,
                });
            }
        }

        // 2. Start bundled Next.js standalone server on 127.0.0.1:3456
        if (!await Program.IsHttpReadyAsync($"http://127.0.0.1:{_webPort}/api/sync", 500))
        {
            var nodeExe = Path.Combine(_baseDir, "node", "node.exe");
            var webRoot = Path.Combine(_baseDir, "web-server");
            var serverJs = Path.Combine(webRoot, "apps", "web", "server.js");
            if (!File.Exists(serverJs))
            {
                serverJs = Path.Combine(webRoot, "server.js");
            }

            if (!File.Exists(nodeExe) || !File.Exists(serverJs))
            {
                return (false, $"Bismac Card installation files are missing.\nExpected:\n{nodeExe}\n{serverJs}");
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

            Program.LoadEnvIntoProcess(Path.Combine(webRoot, ".env.local"), psi);
            Program.LoadEnvIntoProcess(Path.Combine(_dataDir, "cloud-sync.env"), psi);

            psi.Environment["NODE_ENV"] = "production";
            psi.Environment["PORT"] = _webPort.ToString();
            psi.Environment["HOSTNAME"] = "127.0.0.1";
            psi.Environment["MAGICCARD_OFFLINE_MODE"] = "true";
            psi.Environment["MAGICCARD_DATA_DIR"] = _dataDir;

            _webProc = Process.Start(psi);

            var ready = await Program.WaitForHttpAsync($"http://127.0.0.1:{_webPort}/api/sync", 25000);
            if (!ready)
            {
                return (false, "Bismac Card local server took too long to start. Please try launching again.");
            }
        }

        return (true, null);
    }

    private async Task<bool> InitializeWebView2Async()
    {
        try
        {
            var userDataFolder = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "MagicCardDesktop",
                "WebView2Data"
            );
            Directory.CreateDirectory(userDataFolder);

            var env = await CoreWebView2Environment.CreateAsync(null, userDataFolder);
            await _webView.EnsureCoreWebView2Async(env);

            var settings = _webView.CoreWebView2.Settings;
            settings.AreDefaultContextMenusEnabled = false;
            settings.AreDevToolsEnabled = false;
            settings.IsStatusBarEnabled = false;
            settings.IsZoomControlEnabled = true;
            settings.AreBrowserAcceleratorKeysEnabled = true;

            _webView.CoreWebView2.NewWindowRequested += (_, args) =>
            {
                var uri = args.Uri ?? string.Empty;
                args.Handled = true;
                if (uri.StartsWith($"http://127.0.0.1:{_webPort}", StringComparison.OrdinalIgnoreCase) ||
                    uri.StartsWith($"http://localhost:{_webPort}", StringComparison.OrdinalIgnoreCase))
                {
                    _webView.CoreWebView2.Navigate(uri);
                }
                else if (!string.IsNullOrWhiteSpace(uri))
                {
                    try { Process.Start(new ProcessStartInfo { FileName = uri, UseShellExecute = true }); } catch { }
                }
            };

            _webView.NavigationCompleted += (_, _) =>
            {
                if (!_initialLoadDone)
                {
                    _initialLoadDone = true;
                    _webView.Visible = true;
                    _splashPanel.Visible = false;
                }
            };

            return true;
        }
        catch
        {
            return false;
        }
    }

    private void OnFormClosedCleanup(object? sender, FormClosedEventArgs e)
    {
        Program.TryKill(_webProc);
        Program.TryKill(_agentProc);
    }
}
