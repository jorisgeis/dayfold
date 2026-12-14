import AppKit

// The two icons are live Finder items. Keep the arrow centered between them.
let valley = NSImage(contentsOfFile: "site/dashboard/valley.webp")!
for scale in [1, 2] {
  let bitmap = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: 660 * scale, pixelsHigh: 422 * scale,
    bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
    colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  let context = NSGraphicsContext(bitmapImageRep: bitmap)!
  NSGraphicsContext.current = context
  context.imageInterpolation = .high
  context.cgContext.scaleBy(x: CGFloat(scale), y: CGFloat(scale))
  valley.draw(in: NSRect(x: 0, y: 0, width: 660, height: 422))
  let ink = NSColor(red: 0.1, green: 0.15, blue: 0.16, alpha: 1)
  let instruction = NSAttributedString(
    string: "Drag Dayfold to Applications",
    attributes: [
      .font: NSFont.systemFont(ofSize: 21, weight: .semibold),
      .foregroundColor: ink,
    ])
  instruction.draw(at: NSPoint(x: (660 - instruction.size().width) / 2, y: 354))
  let arrow = NSBezierPath()
  arrow.lineWidth = 3.5
  arrow.lineCapStyle = .round
  arrow.lineJoinStyle = .round
  arrow.move(to: NSPoint(x: 298, y: 260))
  arrow.line(to: NSPoint(x: 362, y: 260))
  arrow.move(to: NSPoint(x: 349, y: 273))
  arrow.line(to: NSPoint(x: 362, y: 260))
  arrow.line(to: NSPoint(x: 349, y: 247))
  ink.withAlphaComponent(0.7).setStroke()
  arrow.stroke()
  let suffix = scale == 1 ? "" : "@2x"
  let url = URL(fileURLWithPath: "build/installer\(suffix).png")
  try bitmap.representation(using: .png, properties: [:])!.write(to: url)
}
