// Test helper on the throwaway Mac: lists windows, and clicks inside one of them like a mouse does.
// mac-window list | mac-window click <owner words,comma> <min width> <max width> <x part> <y part> | mac-window close <owner>
import AppKit
struct W { let owner: String, pid: Int, name: String, r: CGRect, layer: Int }
func windows() -> [W] {
  let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
  return all.compactMap { d in
    guard let b = d[kCGWindowBounds as String] as? NSDictionary, let r = CGRect(dictionaryRepresentation: b) else { return nil }
    return W(owner: d[kCGWindowOwnerName as String] as? String ?? "", pid: d[kCGWindowOwnerPID as String] as? Int ?? 0, name: d[kCGWindowName as String] as? String ?? "", r: r, layer: d[kCGWindowLayer as String] as? Int ?? 0)
  }
}
func click(_ p: CGPoint) {
  let src = CGEventSource(stateID: .hidSystemState)
  for t in [CGEventType.mouseMoved, .leftMouseDown, .leftMouseUp] {
    CGEvent(mouseEventSource: src, mouseType: t, mouseCursorPosition: p, mouseButton: .left)?.post(tap: .cghidEventTap); usleep(120_000)
  }
  print("clicked \(Int(p.x)),\(Int(p.y))")
}
let a = CommandLine.arguments
switch a.count > 1 ? a[1] : "" {
case "list": for w in windows() where w.r.width > 60 && w.r.height > 40 { print("\(w.owner) | \(w.name) | \(Int(w.r.minX)),\(Int(w.r.minY)) \(Int(w.r.width))x\(Int(w.r.height)) | layer \(w.layer)") }
case "click":
  let words = a[2].split(separator: ",").map(String.init), lo = Double(a[3])!, hi = Double(a[4])!
  guard let w = windows().first(where: { w in w.r.width >= lo && w.r.width <= hi && w.r.height > 120 && words.contains { w.owner.contains($0) } }) else { print("no such window"); exit(1) }
  print("window of \(w.owner) \(w.r)"); click(CGPoint(x: w.r.minX + w.r.width * Double(a[5])!, y: w.r.minY + w.r.height * Double(a[6])!))
case "at": click(CGPoint(x: Double(a[2])!, y: Double(a[3])!))
case "close":
  guard let w = windows().first(where: { $0.owner == a[2] && $0.layer == 0 && $0.r.width > 300 }) else { print("no such window"); exit(1) }
  print("window \(w.name) \(w.r)"); click(CGPoint(x: w.r.minX + 20, y: w.r.minY + 20))
default: exit(2)
}
