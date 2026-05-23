@echo off
chcp 65001 >nul
echo ========================================
echo   GitHub 发布辅助脚本
echo ========================================
echo.

REM 检查 Git 是否安装
where git >nul 2>&1
if %errorlevel% neq 0 (
    echo [错误] 未检测到 Git，请先安装 Git
    echo 下载地址: https://git-scm.com/download/win
    echo.
    echo 安装完成后，请重新打开命令提示符，再运行此脚本
    pause
    exit /b 1
)

echo [成功] 检测到 Git
echo.

REM 设置仓库地址（需要用户修改）
set REPO_URL=https://github.com/YOUR_USERNAME/ai-platform-aggregator.git

echo 正在初始化 Git 仓库...
git init
if %errorlevel% neq 0 (
    echo [错误] Git 初始化失败
    pause
    exit /b 1
)
echo.

echo 正在添加文件...
git add .
echo.

echo 正在提交...
git commit -m "Initial release: AI Platform Aggregator v1.0.0"
echo.

REM 检查远程仓库是否已设置
git remote -v | findstr "origin" >nul
if %errorlevel% neq 0 (
    echo.
    echo [提示] 未检测到远程仓库
    echo 请先在 GitHub 上创建仓库，然后运行以下命令：
    echo   git remote add origin ^<您的仓库地址^>
    echo.
    echo 或者修改本脚本中的 REPO_URL 变量，然后重新运行
    echo.
    echo 仓库地址格式: https://github.com/您的用户名/仓库名.git
    echo.
)

echo ========================================
echo   Git 仓库初始化完成！
echo ========================================
echo.
echo 接下来的步骤：
echo 1. 在 GitHub 上创建新仓库
echo 2. 运行以下命令推送代码：
echo    git remote add origin ^<您的仓库地址^>
echo    git branch -M main
echo    git push -u origin main
echo.
echo 3. 创建 Release 并上传 dist 文件夹中的安装包
echo ========================================
echo.
pause
