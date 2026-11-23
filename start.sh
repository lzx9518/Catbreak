#!/bin/zsh
# 启动小猫课间（Cat Break）
cd "$(dirname "$0")/app"
export PATH=/opt/homebrew/bin:$PATH
[ -d out ] || npm run build
nohup npx electron . >/dev/null 2>&1 &
echo "🐱 小猫已启动（右下角）。关闭：右键小猫或点菜单栏 🐱 →「退出小猫」"
