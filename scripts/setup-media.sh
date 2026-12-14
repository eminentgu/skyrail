#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p .data
python3 -m venv .data/rtc
.data/rtc/bin/python -m pip install -r packages/media/requirements.txt
swiftc -parse-as-library -O -target "$(uname -m)-apple-macosx14.0" \
  packages/media/Capture.swift -o .data/SkyrailVideo.next
mv .data/SkyrailVideo.next .data/SkyrailVideo
.data/rtc/bin/python packages/media/test_loopback.py
