$c = Get-Content -Raw 'data\content.json' | ConvertFrom-Json
Write-Host 'berita total: ' $c.berita.Count
Write-Host 'komunitas total: ' $c.komunitas.Count
Write-Host 'artikel total: ' $c.artikel.Count
Write-Host '--- berita per region ---'
foreach ($r in @('id','us','cn')) {
  Write-Host '  ' $r ':' ($c.berita | Where-Object { $_.wilayah -eq $r }).Count
}
Write-Host '--- komunitas per region ---'
foreach ($r in @('id','us','cn')) {
  Write-Host '  ' $r ':' ($c.komunitas | Where-Object { $_.wilayah -eq $r }).Count
}
Write-Host '--- artikel per region ---'
foreach ($r in @('id','us','cn')) {
  Write-Host '  ' $r ':' ($c.artikel | Where-Object { $_.wilayah -eq $r }).Count
}