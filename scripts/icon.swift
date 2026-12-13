import AppKit

let out = URL(fileURLWithPath: "build/Dayfold.iconset")
try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
let mark = NSImage(contentsOfFile: "site/dashboard/mark.svg")!
for size in [16, 32, 128, 256, 512] {
  for scale in [1, 2] {
    let n = size * scale
    let bitmap = NSBitmapImageRep(
      bitmapDataPlanes: nil, pixelsWide: n, pixelsHigh: n, bitsPerSample: 8, samplesPerPixel: 4,
      hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    let context = NSGraphicsContext(bitmapImageRep: bitmap)!
    NSGraphicsContext.current = context
    context.cgContext.scaleBy(x: Double(n) / 1024, y: Double(n) / 1024)
    NSColor(red: 1, green: 0.975, blue: 0.924, alpha: 1).setFill()
    NSBezierPath(
      roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 192, yRadius: 192
    ).fill()
    mark.draw(in: NSRect(x: 180, y: 240, width: 664, height: 544))
    let file = "icon_\(size)x\(size)" + (scale == 1 ? "" : "@2x") + ".png"
    try bitmap.representation(using: .png, properties: [:])!.write(
      to: out.appendingPathComponent(file))
  }
}
