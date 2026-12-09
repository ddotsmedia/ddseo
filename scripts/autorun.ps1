# DDSEO unattended build loop. Run from D:\Websites\ddseo:  powershell -ExecutionPolicy Bypass -File scripts\autorun.ps1
# Repeats "continue" in the latest Claude Code session; switches Haiku/Sonnet on NEXT: lines; stops on DONE:, BLOCKED: or 3 identical replies.
$model = "haiku"; $last = ""; $same = 0
for ($i = 1; $i -le 300; $i++) {
  $out = (claude -c -p "continue" --permission-mode auto --model $model 2>&1 | Out-String)
  Add-Content -Path "docs\autorun.log" -Value ("--- run $i ($model) " + (Get-Date -Format s) + "`n" + $out)
  Write-Host ("[$i/$model] " + ($out.Trim() -split "`n")[-1])
  if ($out -match "DONE:")    { Write-Host "Project complete."; break }
  if ($out -match "BLOCKED:") { Write-Host "Blocked - see docs\BLOCKERS.md"; break }
  if ($out -match "NEXT: \[S\]")       { $model = "sonnet" }
  elseif ($out -match "NEXT: Haiku")   { $model = "haiku" }
  if ($out -eq $last) { $same++ } else { $same = 0 }; $last = $out
  if ($same -ge 2) { Write-Host "Same reply 3 times - stopping."; break }
}
