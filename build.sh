#!/bin/bash
rm -rf .build-staging
mkdir -p .build-staging/node_modules/chart.js/dist
mkdir -p .build-staging/node_modules/sql.js/dist

# 只复制核心源码
cp main.js preload.js package.json .build-staging/
cp -r src renderer assets .build-staging/

# 只复制必需的依赖文件（砍掉文档/示例/调试版本等）
cp node_modules/chart.js/dist/chart.umd.js .build-staging/node_modules/chart.js/dist/
cp node_modules/chart.js/package.json .build-staging/node_modules/chart.js/
cp node_modules/sql.js/dist/sql-wasm.js .build-staging/node_modules/sql.js/dist/
cp node_modules/sql.js/dist/sql-wasm.wasm .build-staging/node_modules/sql.js/dist/
cp node_modules/sql.js/package.json .build-staging/node_modules/sql.js/

npx asar pack .build-staging "dist/屏幕时间统计器/resources/app.asar"
rm -rf .build-staging

# 清理 Electron 无用文件
cd "dist/屏幕时间统计器"
rm -f LICENSES.chromium.html LICENSE.electron.txt
cd locales
for f in *.pak; do
  case "$f" in zh-CN.pak|zh-TW.pak) ;; *) rm -f "$f" ;; esac
done
cd ../..
echo "构建完成"
