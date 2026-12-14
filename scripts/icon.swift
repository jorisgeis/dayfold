import AppKit

let mark = NSImage(contentsOfFile: "site/dashboard/mark.svg")!
func render(_ n: Int, to file: URL, toolbar: Bool = false) throws {
  let bitmap = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: n, pixelsHigh: n, bitsPerSample: 8, samplesPerPixel: 4,
    hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  let context = NSGraphicsContext(bitmapImageRep: bitmap)!
  NSGraphicsContext.saveGraphicsState()
  defer { NSGraphicsContext.restoreGraphicsState() }
  NSGraphicsContext.current = context
  context.cgContext.scaleBy(x: Double(n) / 1024, y: Double(n) / 1024)
  if toolbar {
    // Let the sun fill the small toolbar slot on both light and dark themes.
    mark.draw(in: NSRect(x: 0, y: 93, width: 1024, height: 838))
  } else {
    NSColor(red: 1, green: 0.975, blue: 0.924, alpha: 1).setFill()
    NSBezierPath(
      roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 192, yRadius: 192
    ).fill()
    mark.draw(in: NSRect(x: 180, y: 240, width: 664, height: 544))
  }
  try bitmap.representation(using: .png, properties: [:])!.write(to: file)
}

// The unpacked extension also works directly from a checkout. Regenerate its
// checked-in PNGs with "swift scripts/icon.swift --extension" when the mark changes.
if CommandLine.arguments.contains("--extension") {
  let icons = URL(fileURLWithPath: "extension/icons")
  try FileManager.default.createDirectory(at: icons, withIntermediateDirectories: true)
  for n in [16, 32, 48, 128] {
    try render(n, to: icons.appendingPathComponent("sun-\(n).png"), toolbar: true)
  }
} else {
  let out = URL(fileURLWithPath: "build/Dayfold.iconset")
  try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
  for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
      let file = "icon_\(size)x\(size)" + (scale == 1 ? "" : "@2x") + ".png"
      try render(size * scale, to: out.appendingPathComponent(file))
    }
  }
}
