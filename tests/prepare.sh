#!/bin/sh
# Makes a test copy of the extension that talks to the fake Telegram (127.0.0.1:8765)
cd "$(dirname "$0")"
rm -rf ext && cp -r ../extension ext
sed -i "s#https://api.telegram.org#http://127.0.0.1:8765#g" ext/background.js
sed -i "s/mode: 'closed'/mode: 'open'/" ext/content.js
echo "Test copy ready. Now run: python run_tests.py"
