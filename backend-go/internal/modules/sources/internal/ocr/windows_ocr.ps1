$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapTransform, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType=WindowsRuntime]

$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
$methods = @{}
$engines = @{}

function Await-WinRT($operation, [Type]$resultType) {
    if (!$methods.ContainsKey($resultType)) { $methods[$resultType] = $asTask.MakeGenericMethod($resultType) }
    $task = $methods[$resultType].Invoke($null, @($operation))
    $task.GetAwaiter().GetResult()
}

function Get-LocalGlyphs($request) {
    # Rasterize a bounded alphabet in the Windows UI font, never a document font.
    Add-Type -AssemblyName System.Drawing
    $s = [int]$request.size
    if ($s -lt 9 -or $s -gt 20 -or $request.alphabet.Length -ne 3755) { throw 'invalid-glyph-grid' }
    $letters = $request.alphabet.PadRight(3760)
    $face = if ($request.bitmap -eq 'true') { 'SimSun' } else { 'Microsoft YaHei' }
    $font = [Drawing.Font]::new($face, [single]$s, [Drawing.GraphicsUnit]::Pixel)
    $sheet = [Drawing.Bitmap]::new(($s * 16 + 30), ($s * 2 * 235 + 30), [Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $g = [Drawing.Graphics]::FromImage($sheet)
    $buffer = [IO.MemoryStream]::new()
    try {
        $g.Clear([Drawing.Color]::White)
        $g.TextRenderingHint = [Drawing.Text.TextRenderingHint]::AntiAliasGridFit
        for ($i = 0; $i -lt 235; $i++) {
            $g.DrawString($letters.Substring(($i * 16), 16), $font, [Drawing.Brushes]::Black, 10, (10 + $s * 2 * $i))
        }
        $sheet.Save($buffer, [Drawing.Imaging.ImageFormat]::Png)
        return @{ glyphs = [Convert]::ToBase64String($buffer.ToArray()) }
    } finally {
        $buffer.Dispose()
        $g.Dispose()
        $sheet.Dispose()
        $font.Dispose()
    }
}

function Read-Page($request) {
    if ($request.mode -eq 'glyphs') { return Get-LocalGlyphs $request }
    $pattern = if ($request.language -eq 'en-US') { 'en-*' } else { 'zh-Hans*' }
    if (!$engines.ContainsKey($pattern)) {
        $language = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | Where-Object { $_.LanguageTag -like $pattern } | Select-Object -First 1
        if ($null -eq $language) { throw 'windows-ocr-language-unavailable' }
        $engines[$pattern] = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)
        if ($null -eq $engines[$pattern]) { throw 'windows-ocr-unavailable' }
    }
    if ($request.mode -eq 'probe') { return @{ available = $true } }
    $file = Await-WinRT ([Windows.Storage.StorageFile]::GetFileFromPathAsync([IO.Path]::GetFullPath($request.path))) ([Windows.Storage.StorageFile])
    $stream = Await-WinRT ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    try {
        $decoder = Await-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $width = [double]$decoder.PixelWidth
        $height = [double]$decoder.PixelHeight
        if ($width * $height -gt 16000000) { throw 'windows-ocr-image-limit' }
        $long = [Math]::Max($width, $height)
        $limit = [Windows.Media.Ocr.OcrEngine]::MaxImageDimension
        # Give small screenshots enough pixels for character recognition. Keep
        # normal scans at native size and fit very wide pages to the engine.
        $scale = [Math]::Min(1.0, $limit / $long)
        if ($long -lt 600) { $scale = [Math]::Min(2.5, 800.0 / $long) }
        $scan = $request.mode -eq 'page' -and $long -ge 600 -and $long -lt 1024
        if ($scan) { $scale = [Math]::Min(1.75, $limit / $long) }
        $transform = [Windows.Graphics.Imaging.BitmapTransform]::new()
        $transform.ScaledWidth = [uint32][Math]::Max(1.0, [Math]::Round($width * $scale))
        $transform.ScaledHeight = [uint32][Math]::Max(1.0, [Math]::Round($height * $scale))
        $transform.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Cubic
        if ($scan) { $transform.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Linear }
        $operation = $decoder.GetSoftwareBitmapAsync(
            [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
            [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $transform,
            [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation,
            [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)
        $bitmap = Await-WinRT $operation ([Windows.Graphics.Imaging.SoftwareBitmap])
        try {
            $result = Await-WinRT ($engines[$pattern].RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
            $lines = foreach ($line in $result.Lines) { $line.Text }
            return @{ text = $lines -join "`n" }
        } finally { $bitmap.Dispose() }
    } finally { $stream.Dispose() }
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
    try { $response = Read-Page ($line | ConvertFrom-Json) }
    catch { $response = @{ failed = $true } }
    [Console]::Out.WriteLine(($response | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
}
