param([string]$Pkg = '', [string]$Root = 'dsh\node_modules\@deepseek-ai')
$p = 'D:\DeepSeek Harness\resources\app.asar'
$fs = [System.IO.File]::OpenRead($p)
$br = New-Object System.IO.BinaryReader($fs)
$null = $br.ReadUInt32(); $null = $br.ReadUInt32(); $null = $br.ReadUInt32()
$d = $br.ReadUInt32()
$bytes = $br.ReadBytes($d)
$json = [System.Text.Encoding]::UTF8.GetString($bytes)
$fs.Close()
$h = $json | ConvertFrom-Json
function Walk($node, $prefix) {
  foreach ($prop in $node.files.PSObject.Properties) {
    $name = $prop.Name
    $child = $prop.Value
    $path = "$prefix\$name"
    if ($child.files) { Walk $child $path } else { Write-Output ("{0}  size={1}" -f $path, $child.size) }
  }
}
if ($Pkg -eq '') {
  $node = $h.files.'dsh'.files.'node_modules'.files.'@deepseek-ai'
  Write-Output 'PACKAGES:'
  $node.files.PSObject.Properties.Name | ForEach-Object { Write-Output "  $_" }
  exit 0
}
$node = $h.files.'dsh'.files.'node_modules'.files.'@deepseek-ai'.files.$Pkg
if (-not $node) { Write-Output "NOT FOUND: $Pkg"; exit 1 }
Walk $node $Pkg
