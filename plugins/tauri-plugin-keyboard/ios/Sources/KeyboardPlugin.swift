import ObjectiveC
import Tauri
import UIKit
import WebKit

/// Pins the webview against the keyboard. By default the system nudges the
/// webview's scroll view around as the keyboard animates in, hiding whatever
/// the caret is in. Pinned, the page always matches the screen, and the
/// shortfall of `visualViewport` is exactly the keyboard: the page avoids it
/// itself, and no keyboard state crosses the bridge.
class KeyboardPlugin: Plugin {
  private var contentOffsetPin: NSKeyValueObservation?

  @objc public override func load(webview: WKWebView) {
    // The system's automatic inset adjustment is the source of the jump.
    webview.scrollView.contentInsetAdjustmentBehavior = .never
    _ = suppressInputAccessoryBar
    _ = allowProgrammaticFocus
    // Even so, WebKit scrolls the native scroll view on focus to reveal the
    // caret, not knowing the page already made room, shoving the whole app
    // up out of the window. The page is always exactly viewport-sized (inner
    // elements do the scrolling, and the viewport meta disables pinch zoom),
    // so any native offset is that nudge: pin it back to zero.
    contentOffsetPin = webview.scrollView.observe(\.contentOffset, options: [.new]) {
      scrollView, _ in
      guard scrollView.contentOffset != .zero else { return }
      scrollView.setContentOffset(.zero, animated: false)
    }
  }
}

/// `WKContentView`, the webview's private first responder, returns the
/// form-assistant bar (‹ › Done) above the keyboard from `inputAccessoryView`.
/// This replaces the getter on the class, so it holds for content views not
/// yet created. A WebKit rename makes the lookup fail, and the bar stays,
/// rather than a crash.
private let suppressInputAccessoryBar: Void = {
  guard let contentClass = NSClassFromString("WKContentView") else { return }
  let selector = NSSelectorFromString("inputAccessoryView")
  let block: @convention(block) (AnyObject) -> UIView? = { _ in nil }
  let implementation = imp_implementationWithBlock(block)
  if let method = class_getInstanceMethod(contentClass, selector) {
    class_replaceMethod(contentClass, selector, implementation, method_getTypeEncoding(method))
  } else {
    class_replaceMethod(contentClass, selector, implementation, "@@:")
  }
}()

/// WebKit raises the keyboard only for a `focus()` inside a user gesture, so
/// a focus after an async hop moves DOM focus with the keyboard down. This
/// makes `WKContentView`'s focus notification always report user
/// interaction: the same swizzle Capacitor and Cordova ship as
/// `keyboardDisplayRequiresUserAction = false`. A WebKit rename makes the
/// lookup fail, and the keyboard stays down, rather than a crash.
private let allowProgrammaticFocus: Void = {
  guard let contentClass = NSClassFromString("WKContentView") else { return }
  let selector = NSSelectorFromString(
    "_elementDidFocus:userIsInteracting:blurPreviousNode:activityStateChanges:userObject:")
  guard let method = class_getInstanceMethod(contentClass, selector) else { return }
  typealias ElementDidFocus =
    @convention(c) (AnyObject, Selector, UnsafeRawPointer, Bool, Bool, UInt, AnyObject?) -> Void
  let original = unsafeBitCast(method_getImplementation(method), to: ElementDidFocus.self)
  let replacement:
    @convention(block) (AnyObject, UnsafeRawPointer, Bool, Bool, UInt, AnyObject?) -> Void = {
      view, element, _, blurPreviousNode, activityStateChanges, userObject in
      original(view, selector, element, true, blurPreviousNode, activityStateChanges, userObject)
    }
  method_setImplementation(method, imp_implementationWithBlock(replacement))
}()

@_cdecl("init_plugin_keyboard")
public func initPlugin() -> Plugin {
  return KeyboardPlugin()
}
