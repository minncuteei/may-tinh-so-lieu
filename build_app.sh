#!/usr/bin/env bash
set -euo pipefail

PROJ="/Users/nhatminh/Documents/máy tính.local"
APP_LOCAL="$PROJ/Máy Tính Số Liệu.app"
APP_SYSTEM="/Applications/Máy Tính Số Liệu.app"
DMG_OUT="$PROJ/calculator.dmg"
STAGE="$PROJ/native/dmg_stage"
UPDATES_DIR="$PROJ/updates"

echo "1/4 Biên dịch Máy Tính Số Liệu.app..."
rm -rf "$APP_LOCAL"
mkdir -p "$APP_LOCAL/Contents/MacOS" "$APP_LOCAL/Contents/Resources/web" "$UPDATES_DIR"

swiftc -O -framework Cocoa -framework WebKit \
  "$PROJ/native/main.swift" \
  -o "$APP_LOCAL/Contents/MacOS/MayTinhSoLieu"

cp "$PROJ/src/index.html" "$PROJ/src/styles.css" "$PROJ/src/app.js" "$PROJ/version.json" "$APP_LOCAL/Contents/Resources/web/"
cp -R "$PROJ/src/static" "$APP_LOCAL/Contents/Resources/web/"
cp "$PROJ/native/AppIcon.icns" "$APP_LOCAL/Contents/Resources/AppIcon.icns"

APP_VER=$(/usr/bin/python3 -c "import json; print(json.load(open('$PROJ/version.json'))['version'])")

cat > "$APP_LOCAL/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>vi</string>
  <key>CFBundleExecutable</key>
  <string>MayTinhSoLieu</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>com.nhatminh.maytinhsolieu</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>Máy Tính Số Liệu</string>
  <key>CFBundleDisplayName</key>
  <string>Máy Tính Số Liệu</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${APP_VER}</string>
  <key>CFBundleVersion</key>
  <string>${APP_VER}</string>
  <key>LSMinimumSystemVersion</key>
  <string>13.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
PLIST

codesign --force --deep --sign - "$APP_LOCAL"

echo "2/4 Tạo gói cập nhật updates/web.zip..."
rm -f "$UPDATES_DIR/web.zip"
(cd "$APP_LOCAL/Contents/Resources/web" && /usr/bin/zip -r -q "$UPDATES_DIR/web.zip" .)

echo "3/4 Cập nhật vào /Applications/..."
rm -rf "$APP_SYSTEM"
ditto "$APP_LOCAL" "$APP_SYSTEM"

echo "4/4 Đóng gói calculator.dmg..."
rm -rf "$STAGE" "$DMG_OUT" "$PROJ/Máy Tính Số Liệu.dmg"
mkdir -p "$STAGE"
ditto "$APP_LOCAL" "$STAGE/Máy Tính Số Liệu.app"
ln -s /Applications "$STAGE/Applications"

hdiutil create \
  -volname "Máy Tính Số Liệu" \
  -srcfolder "$STAGE" \
  -ov -format UDZO \
  "$DMG_OUT" >/dev/null

rm -rf "$STAGE"
echo "Hoàn tất v${APP_VER}: $APP_SYSTEM | $UPDATES_DIR/web.zip | $DMG_OUT"
