# NetViz network scan for Windows. Only scan a network you own or may look at.
#   irm https://netviz.woofi-developments.at/scan.ps1 | iex
# Uses the Python on this PC. Without one it fetches the official portable Python from python.org into a
# temporary folder: nothing is installed, and the download is checked before it runs.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$site = if ($env:NETVIZ_SITE) { $env:NETVIZ_SITE } else { 'https://netviz.woofi-developments.at' }
$dir = Join-Path $env:TEMP 'netviz-scan'
New-Item -ItemType Directory -Force $dir | Out-Null

$python = $null
foreach ($name in 'py', 'python') {
  if (Get-Command $name -ErrorAction SilentlyContinue) {
    # The Store puts a "python" on the path that only opens the Store: it has to answer to count.
    try { if ((& $name -c 'print(3)' 2>$null) -eq '3') { $python = $name; break } } catch {}
  }
}
if (-not $python) {
  $zip = Join-Path $dir 'python.zip'
  $python = Join-Path $dir 'python\python.exe'
  if (-not (Test-Path $python)) {
    Write-Host 'Fetching portable Python from python.org (about 11 MB) ...'
    Invoke-WebRequest 'https://www.python.org/ftp/python/3.13.11/python-3.13.11-embed-amd64.zip' -OutFile $zip -UseBasicParsing
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne '1ec066fb61ba5e8c73e29e048cd07c26850f74585e3a116005135b31b8004890') { throw 'The download does not match. Nothing was run.' }
    Expand-Archive $zip -DestinationPath (Join-Path $dir 'python') -Force
  }
}
$script = Join-Path $dir 'netviz-scan.py'
Invoke-WebRequest "$site/netviz-scan.py" -OutFile $script -UseBasicParsing
& $python $script
