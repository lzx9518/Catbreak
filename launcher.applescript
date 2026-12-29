-- 小猫课间：启动桌面小猫（已经在运行时，会把它叫回屏幕上）
set appDir to (POSIX path of (path to documents folder)) & "CatBreak/cat-break/app"
set electronBin to appDir & "/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"
try
	do shell script "test -x " & quoted form of electronBin
on error
	display dialog "找不到小猫的程序：" & return & appDir & return & return & "它应该放在「文稿 / CatBreak / cat-break」里。" buttons {"好"} default button 1 with title "小猫课间"
	return
end try
-- 用「;」而不是「&&」：否则会留下一个 sh 一直占着输出，启动器退不出去，再点图标就没反应
do shell script "cd " & quoted form of appDir & " || exit 1; nohup " & quoted form of electronBin & " . > /dev/null 2>&1 &"
