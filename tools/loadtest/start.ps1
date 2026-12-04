param(
    [string]$Python = "python",
    [string]$Jar = "target/westlake-sword-0.0.1-SNAPSHOT.jar",
    [int]$StageSeconds = 60,
    [int]$SoakSeconds = 600
)

# 全程仅使用新建的专用库，退出时只关闭本脚本启动的进程。
$ErrorActionPreference = "Stop"
$root = (Resolve-Path "$PSScriptRoot/../..").Path
Set-Location $root
if (!(Test-Path $Jar)) { throw "请先构建后端 jar：$Jar" }
foreach ($port in @(8086, 18087)) {
    if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
        throw "测试端口 $port 已占用，请先确认已有测试是否结束。"
    }
}

$runId = Get-Date -Format "yyyyMMdd_HHmmss"
$dbName = "westlake_load_$runId"
$outDir = [IO.Path]::GetFullPath("$root/backups/loadtest/$runId")
New-Item -ItemType Directory -Path $outDir -Force | Out-Null
$config = @{
    database = $dbName
    base = "http://127.0.0.1:8086/api"
    model = "http://127.0.0.1:18087"
    output = $outDir
    users = 120
    run = $runId
    jar = [IO.Path]::GetFullPath($Jar)
}
$config | ConvertTo-Json | Set-Content "$PSScriptRoot/local-run.json" -Encoding utf8NoBOM
& mysql -u root -e "CREATE DATABASE $dbName CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
if ($LASTEXITCODE -ne 0) { throw "独立数据库创建失败，未启动负载。" }

$envNames = @("SPRING_DATASOURCE_URL", "SERVER_PORT", "APP_DEMO", "APP_UPLOAD", "AI_BASE_URL", "AI_API_KEY", "AI_MODEL", "AI_TIMEOUT_SECONDS", "AI_VOICE_ENABLED", "PYTHONIOENCODING")
$oldEnv = @{}
foreach ($name in $envNames) { $oldEnv[$name] = [Environment]::GetEnvironmentVariable($name) }
$appProcess = $null
$modelProcess = $null
try {
    $env:SPRING_DATASOURCE_URL = "jdbc:mysql://localhost:3306/${dbName}?characterEncoding=UTF-8&serverTimezone=Asia/Shanghai"
    $env:SERVER_PORT = "8086"
    $env:APP_DEMO = "false"
    $env:APP_UPLOAD = "$outDir/uploads"
    $env:AI_BASE_URL = "http://127.0.0.1:18087/v1"
    $env:AI_API_KEY = "local-loadtest-only"
    $env:AI_MODEL = "mock-load-model"
    $env:AI_TIMEOUT_SECONDS = "5"
    $env:AI_VOICE_ENABLED = "false"
    $env:PYTHONIOENCODING = "utf-8"
    $modelProcess = Start-Process -FilePath $Python -ArgumentList "tools/loadtest/mock_model.py" -WindowStyle Hidden -PassThru -RedirectStandardOutput "$outDir/model.log" -RedirectStandardError "$outDir/model-error.log"
    $appProcess = Start-Process -FilePath java -ArgumentList @("-Xms256m", "-Xmx1024m", "-jar", $Jar) -WindowStyle Hidden -PassThru -RedirectStandardOutput "$outDir/server.log" -RedirectStandardError "$outDir/server-error.log"
    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        if ($appProcess.HasExited) { throw "测试服务启动失败，请查看 $outDir/server.log" }
        try {
            Invoke-WebRequest "http://127.0.0.1:8086/api/events" -TimeoutSec 2 | Out-Null
            $ready = $true
            break
        } catch {
            # 未登录返回 401 也表示应用已完成初始化。
            if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401) {
                $ready = $true
                break
            }
            Start-Sleep -Seconds 1
        }
    }
    if (!$ready) { throw "测试服务未就绪，停止压测。" }
    & $Python tools/loadtest/prepare.py
    if ($LASTEXITCODE -ne 0) { throw "测试数据准备失败，未开始压测。" }
    & $Python -u tools/loadtest/run.py --stage-seconds $StageSeconds --soak-seconds $SoakSeconds
    if ($LASTEXITCODE -ne 0) { throw "压测失败，请查看 $outDir 中的已保存结果。" }
    & $Python tools/loadtest/extra.py
    if ($LASTEXITCODE -ne 0) { throw "补充测试失败，请查看 extra.json。" }
    & $Python tools/loadtest/report.py
    if ($LASTEXITCODE -ne 0) { throw "报告生成失败，原始测试结果已保存。" }
    Write-Host "测试完成：$outDir；隔离数据库保留供复查：$dbName"
} finally {
    foreach ($proc in @($appProcess, $modelProcess)) {
        if ($null -ne $proc -and !$proc.HasExited) { Stop-Process -Id $proc.Id }
    }
    foreach ($name in $envNames) { [Environment]::SetEnvironmentVariable($name, $oldEnv[$name]) }
}
