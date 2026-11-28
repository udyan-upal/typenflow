#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

ICONSET_DIR="$TMP_DIR/icon.iconset"
mkdir -p "$ICONSET_DIR"

# Render crisp 1024x1024 PNG matching assets/logo.svg (Keystroke Trail + Mic, Porcelain & Burnished Bronze)
cat > "$TMP_DIR/render_icon.swift" << 'EOF'
import Cocoa

let size: CGFloat = 1024
let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: Int(size),
    pixelsHigh: Int(size),
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
)!

NSGraphicsContext.saveGraphicsState()
let ctx = NSGraphicsContext(bitmapImageRep: rep)!
NSGraphicsContext.current = ctx
let cg = ctx.cgContext

// Flip to top-left coordinates to match logo.svg (viewBox 0 0 38 38)
cg.translateBy(x: 0, y: size)
cg.scaleBy(x: 1, y: -1)

// Standard macOS icon inset (~824x824 squircle centered in 1024x1024 canvas)
let pad: CGFloat = 100
let box: CGFloat = size - pad * 2
let s: CGFloat = box / 38.0

func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
    CGPoint(x: pad + x * s, y: pad + y * s)
}

// Soft drop shadow
cg.saveGState()
cg.setShadow(offset: CGSize(width: 0, height: -14), blur: 28, color: NSColor(white: 0, alpha: 0.18).cgColor)
let bgRect = CGRect(x: pad + 0.5 * s, y: pad + 0.5 * s, width: 37 * s, height: 37 * s)
let bgPath = CGPath(roundedRect: bgRect, cornerWidth: 9 * s, cornerHeight: 9 * s, transform: nil)
cg.setFillColor(NSColor(red: 0xFA/255.0, green: 0xF9/255.0, blue: 0xF6/255.0, alpha: 1).cgColor)
cg.addPath(bgPath)
cg.fillPath()
cg.restoreGState()

// Subtle warm border
cg.setStrokeColor(NSColor(red: 0x18/255.0, green: 0x17/255.0, blue: 0x15/255.0, alpha: 0.14).cgColor)
cg.setLineWidth(1.0 * s)
cg.addPath(bgPath)
cg.strokePath()

// Keystroke Trail dots
let ink = NSColor(red: 0x18/255.0, green: 0x18/255.0, blue: 0x1B/255.0, alpha: 1)

cg.setFillColor(ink.withAlphaComponent(0.26).cgColor)
let dot1 = CGRect(x: pad + (6.2 - 1.6) * s, y: pad + (19 - 1.6) * s, width: 3.2 * s, height: 3.2 * s)
cg.fillEllipse(in: dot1)

cg.setFillColor(ink.withAlphaComponent(0.58).cgColor)
let dot2 = CGRect(x: pad + (11.2 - 1.7) * s, y: pad + (19 - 1.7) * s, width: 3.4 * s, height: 3.4 * s)
cg.fillEllipse(in: dot2)

// Forward Tab Arrow
cg.setStrokeColor(ink.cgColor)
cg.setLineWidth(2.5 * s)
cg.setLineCap(.round)
cg.setLineJoin(.round)
cg.beginPath()
cg.move(to: pt(15.2, 19))
cg.addLine(to: pt(21.2, 19))
cg.strokePath()

cg.beginPath()
cg.move(to: pt(17.4, 14.8))
cg.addLine(to: pt(21.6, 19))
cg.addLine(to: pt(17.4, 23.2))
cg.strokePath()

// Burnished Bronze Mic Capsule
let bronze = NSColor(red: 0xB8/255.0, green: 0x86/255.0, blue: 0x5B/255.0, alpha: 1)
let micRect = CGRect(x: pad + 26 * s, y: pad + 10.8 * s, width: 4.8 * s, height: 10.6 * s)
let micPath = CGPath(roundedRect: micRect, cornerWidth: 2.4 * s, cornerHeight: 2.4 * s, transform: nil)
cg.setFillColor(bronze.cgColor)
cg.addPath(micPath)
cg.fillPath()

// Mic Cradle + Stand
cg.setStrokeColor(ink.withAlphaComponent(0.85).cgColor)
cg.setLineWidth(1.7 * s)
cg.setLineCap(.round)
cg.beginPath()
cg.move(to: pt(24.2, 19.3))
cg.addCurve(to: pt(28.4, 23.6), control1: pt(24.2, 21.8), control2: pt(26.1, 23.6))
cg.addCurve(to: pt(32.6, 19.3), control1: pt(30.7, 23.6), control2: pt(32.6, 21.8))
cg.strokePath()

cg.beginPath()
cg.move(to: pt(28.4, 23.6))
cg.addLine(to: pt(28.4, 27.0))
cg.strokePath()

NSGraphicsContext.restoreGraphicsState()

let data = rep.representation(using: .png, properties: [:])!
let outURL = URL(fileURLWithPath: CommandLine.arguments[1])
try! data.write(to: outURL)
EOF

swiftc -O "$TMP_DIR/render_icon.swift" -o "$TMP_DIR/render_icon"
"$TMP_DIR/render_icon" "$ROOT_DIR/assets/icon.png"

python3 - "$ROOT_DIR/assets/icon.png" "$ROOT_DIR/assets/icon.icns" "$TMP_DIR" << 'PYEOF'
import os, struct, subprocess, sys

src_png, out_icns, tmp_dir = sys.argv[1], sys.argv[2], sys.argv[3]
specs = [
    (b'icp4', 16),
    (b'icp5', 32),
    (b'icp6', 64),
    (b'ic07', 128),
    (b'ic08', 256),
    (b'ic09', 512),
    (b'ic10', 1024),
    (b'ic11', 32),
    (b'ic12', 64),
    (b'ic13', 256),
    (b'ic14', 512),
]

cache = {}
chunks = []
for ostype, px in specs:
    if px not in cache:
        if px == 1024:
            path = src_png
        else:
            path = os.path.join(tmp_dir, f'icon_{px}.png')
            subprocess.run(
                ['sips', '-z', str(px), str(px), '-s', 'format', 'png', src_png, '--out', path],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        with open(path, 'rb') as f:
            cache[px] = f.read()
    png_bytes = cache[px]
    chunks.append(ostype + struct.pack('>I', 8 + len(png_bytes)) + png_bytes)

body = b''.join(chunks)
with open(out_icns, 'wb') as f:
    f.write(b'icns' + struct.pack('>I', 8 + len(body)) + body)
PYEOF
echo "Generated $ROOT_DIR/assets/icon.png and $ROOT_DIR/assets/icon.icns"
