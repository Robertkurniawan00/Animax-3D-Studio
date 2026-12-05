using System;
using System.IO;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using Microsoft.Win32;

namespace AnimaxStudio.Native;

public partial class AiGenerateDialog : Window
{
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(120) };
    private string? _imageDataUrl;

    public byte[]? ResultGlbBytes { get; private set; }
    public string ResultName { get; private set; } = "AI_Generated_Model";

    public AiGenerateDialog()
    {
        InitializeComponent();
    }

    private void PickImage_Click(object sender, RoutedEventArgs e)
    {
        var dlg = new OpenFileDialog
        {
            Title = "Choose Reference Image for AI Image-to-3D",
            Filter = "Images (*.png;*.jpg;*.jpeg;*.webp)|*.png;*.jpg;*.jpeg;*.webp"
        };
        if (dlg.ShowDialog(this) != true) return;
        byte[] bytes = File.ReadAllBytes(dlg.FileName);
        string ext = Path.GetExtension(dlg.FileName).ToLowerInvariant();
        string mime = ext is ".jpg" or ".jpeg" ? "image/jpeg" : ext == ".webp" ? "image/webp" : "image/png";
        _imageDataUrl = $"data:{mime};base64,{Convert.ToBase64String(bytes)}";
        TxtImagePath.Text = Path.GetFileName(dlg.FileName);
    }

    private void TextTo3D_Click(object sender, RoutedEventArgs e) => _ = RunGenerateAsync("text");
    private void ImageTo3D_Click(object sender, RoutedEventArgs e) => _ = RunGenerateAsync("image");
    private void Cancel_Click(object sender, RoutedEventArgs e)
    {
        DialogResult = false;
        Close();
    }

    private async Task RunGenerateAsync(string mode)
    {
        string provider = (CmbProvider.SelectedItem as ComboBoxItem)?.Tag?.ToString() ?? "worker";
        string prompt = TxtPrompt.Text.Trim();
        string proxyBase = TxtProxyUrl.Text.Trim().TrimEnd('/');
        string keyOrUrl = TxtKeyOrWorker.Text.Trim();

        if (mode == "text" && string.IsNullOrEmpty(prompt))
        {
            TxtStatus.Text = "Enter a 3D asset prompt first.";
            return;
        }
        if (mode == "image" && string.IsNullOrEmpty(_imageDataUrl))
        {
            TxtStatus.Text = "Pick a reference image first.";
            return;
        }

        BtnText3D.IsEnabled = BtnImg3D.IsEnabled = false;
        TxtStatus.Text = $"Submitting {mode}-to-3D job ({provider})...";

        try
        {
            var payload = new
            {
                provider,
                mode,
                prompt,
                imageDataUrl = _imageDataUrl ?? "",
                apiKey = provider != "worker" ? keyOrUrl : "",
                workerUrl = provider == "worker" ? keyOrUrl : "",
            };
            using var content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");
            using var resp = await Http.PostAsync($"{proxyBase}/api/ai3d/generate", content);
            string body = await resp.Content.ReadAsStringAsync();
            using var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;
            if (!resp.IsSuccessStatusCode)
            {
                string errMsg = root.TryGetProperty("error", out var ep) ? ep.GetString() ?? body : $"HTTP {(int)resp.StatusCode}";
                throw new InvalidOperationException(errMsg);
            }

            string status = root.TryGetProperty("status", out var sp) ? sp.GetString() ?? "" : "";
            string? taskId = root.TryGetProperty("taskId", out var tp) ? tp.GetString() : null;
            string? kind = root.TryGetProperty("kind", out var kp) ? kp.GetString() : mode;
            string? glbB64 = root.TryGetProperty("glbBase64", out var gp) ? gp.GetString() : null;

            DateTime deadline = DateTime.UtcNow.AddMinutes(5);
            while (status == "PENDING" && !string.IsNullOrEmpty(taskId))
            {
                if (DateTime.UtcNow > deadline) throw new TimeoutException("AI 3D generation timed out after 5 minutes.");
                await Task.Delay(3000);
                var pollObj = new { provider, taskId, kind, apiKey = provider != "worker" ? keyOrUrl : "" };
                using var pollContent = new StringContent(JsonSerializer.Serialize(pollObj), Encoding.UTF8, "application/json");
                using var pollResp = await Http.PostAsync($"{proxyBase}/api/ai3d/poll", pollContent);
                string pollBody = await pollResp.Content.ReadAsStringAsync();
                using var pollDoc = JsonDocument.Parse(pollBody);
                var pr = pollDoc.RootElement;
                status = pr.TryGetProperty("status", out var pStat) ? pStat.GetString() ?? "" : "";
                int prog = pr.TryGetProperty("progress", out var pProg) ? pProg.GetInt32() : 15;
                TxtStatus.Text = $"Generating 3D ({provider}): {prog}%...";
                if (status == "FAILED")
                {
                    string err = pr.TryGetProperty("error", out var pe) ? pe.GetString() ?? "Job failed" : "Job failed";
                    throw new InvalidOperationException(err);
                }
                if (status == "SUCCEEDED" && pr.TryGetProperty("glbBase64", out var pGlb))
                {
                    glbB64 = pGlb.GetString();
                }
            }

            if (string.IsNullOrEmpty(glbB64))
                throw new InvalidOperationException("No .GLB binary returned from AI provider.");

            ResultGlbBytes = Convert.FromBase64String(glbB64);
            ResultName = $"AI_{provider}";
            DialogResult = true;
            Close();
        }
        catch (Exception ex)
        {
            TxtStatus.Text = $"Error: {ex.Message}";
            BtnText3D.IsEnabled = BtnImg3D.IsEnabled = true;
        }
    }
}
