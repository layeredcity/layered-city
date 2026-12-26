import SwiftUI
import UIKit
import WebKit
import Capacitor

// The app's root. On iPhone: Apple's tab bar (Cities, Threads, About) at the
// bottom, around the one web view that runs Layered City. On iPad: the web
// view alone, with the site's own tabs. The web view is shared by all three tabs and moves into
// whichever tab is showing; React owns everything inside it. The TabBar plugin
// below keeps the bar and React in step.
public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> UIViewController {
        // iPad keeps the web layout's own tabs, right above the lists they
        // switch; Apple's floating bar sat too far from them. Without the
        // TabBar plugin the web page shows its tabs by itself.
        if UIDevice.current.userInterfaceIdiom == .pad {
            let bridge = LCBridgeViewController()
            bridge.usesNativeTabs = false
            return bridge
        }
        return LCTabBarController()
    }

    public func updateUIViewController(_ vc: UIViewController, context: Context) {}
}

/// The Capacitor view controller, with the TabBar plugin registered.
final class LCBridgeViewController: CAPBridgeViewController {
    let tabBarPlugin = TabBarPlugin()
    var usesNativeTabs = true

    override func capacitorDidLoad() {
        if usesNativeTabs {
            bridge?.registerPluginInstance(tabBarPlugin)
        }
        // Swipe in from the left edge to go back, as in other iPhone apps.
        // The site keeps its screens in the browser history, so this steps
        // back through them.
        webView?.allowsBackForwardNavigationGestures = true
        // Cream in light mode, near-black blue in dark mode, so nothing flashes
        // the wrong color while the page draws.
        webView?.isOpaque = false
        webView?.backgroundColor = .lcBackground
        webView?.scrollView.backgroundColor = .lcBackground
        // Follow the text size set in Settings › Display & Brightness.
        webView?.configuration.userContentController.addUserScript(
            WKUserScript(source: Self.textSizeScript(), injectionTime: .atDocumentStart, forMainFrameOnly: true))
        NotificationCenter.default.addObserver(
            self, selector: #selector(textSizeChanged),
            name: UIContentSizeCategory.didChangeNotification, object: nil)
    }

    @objc private func textSizeChanged() {
        webView?.evaluateJavaScript(Self.textSizeScript(), completionHandler: nil)
    }

    /// Scales the page's text with -webkit-text-size-adjust, from about 85%
    /// at the smallest setting to 135% at the largest (capped there so the
    /// layout holds together).
    static func textSizeScript() -> String {
        let percent: Int
        switch UIApplication.shared.preferredContentSizeCategory {
        case .extraSmall: percent = 85
        case .small: percent = 90
        case .medium: percent = 95
        case .large: percent = 100
        case .extraLarge: percent = 110
        case .extraExtraLarge: percent = 120
        case .extraExtraExtraLarge: percent = 128
        default: percent = UIApplication.shared.preferredContentSizeCategory.isAccessibilityCategory ? 135 : 100
        }
        return "document.documentElement.style.webkitTextSizeAdjust = '\(percent)%';"
    }
}

/// One per tab. Holds the shared web view while its tab is showing.
final class WebHostViewController: UIViewController {
    let tabKey: String

    init(tabKey: String) {
        self.tabKey = tabKey
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .lcBackground
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        (tabBarController as? LCTabBarController)?.hostWillAppear(self)
    }

    func adopt(_ child: UIViewController) {
        guard child.parent !== self else { return }
        if child.parent != nil {
            child.willMove(toParent: nil)
            child.view.removeFromSuperview()
            child.removeFromParent()
        }
        addChild(child)
        child.view.frame = view.bounds
        child.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(child.view)
        child.didMove(toParent: self)
    }
}

final class LCTabBarController: UITabBarController, UITabBarControllerDelegate {
    static let keys = ["cities", "threads", "about", "account"]
    let bridgeVC = LCBridgeViewController()
    private var hosts: [WebHostViewController] = []

    override func viewDidLoad() {
        super.viewDidLoad()
        delegate = self
        bridgeVC.tabBarPlugin.controller = self
        let items: [(String, String, String)] = [
            ("cities", "Cities", "building.2"),
            ("threads", "Threads", "point.topleft.down.to.point.bottomright.curvepath"),
            ("about", "About", "info.circle"),
            ("account", "Account", "person.crop.circle"),
        ]
        hosts = items.map { key, title, symbol in
            let host = WebHostViewController(tabKey: key)
            host.tabBarItem = UITabBarItem(title: title, image: UIImage(systemName: symbol), tag: 0)
            return host
        }
        viewControllers = hosts
        hosts[0].loadViewIfNeeded()
        hosts[0].adopt(bridgeVC)
        // Layered City red for the selected tab, a shade darker than the
        // brand red in light mode (#C8323D) so it reads on the glass; the
        // brand red (#EF4853) in dark mode.
        tabBar.tintColor = UIColor { traits in
            traits.userInterfaceStyle == .dark
                ? UIColor(red: 0.937, green: 0.282, blue: 0.325, alpha: 1)
                : UIColor(red: 0.784, green: 0.196, blue: 0.239, alpha: 1)
        }
    }

    func hostWillAppear(_ host: WebHostViewController) {
        host.adopt(bridgeVC)
    }

    // Called for every tap, including on the tab already showing, which React
    // uses to go back to the list (as tapping the current tab does in iOS apps).
    func tabBarController(_ tabBarController: UITabBarController, didSelect viewController: UIViewController) {
        guard let host = viewController as? WebHostViewController else { return }
        bridgeVC.tabBarPlugin.notifyListeners("tabSelected", data: ["tab": host.tabKey])
    }

    /// Show a tab chosen in the web view (a link to a thread, say). Setting
    /// selectedIndex doesn't call the delegate, so React isn't told twice.
    func select(_ key: String) {
        guard let index = Self.keys.firstIndex(of: key), selectedIndex != index else { return }
        selectedIndex = index
    }

    func setBarHidden(_ hidden: Bool) {
        if #available(iOS 18.0, *) {
            setTabBarHidden(hidden, animated: true)
        } else {
            tabBar.isHidden = hidden
        }
    }
}

/// window.Capacitor.Plugins.TabBar: select({ tab }), setHidden({ hidden }),
/// and a "tabSelected" event with { tab } when someone taps the bar.
@objc(TabBarPlugin)
public class TabBarPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "TabBarPlugin"
    public let jsName = "TabBar"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "select", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setHidden", returnType: CAPPluginReturnPromise),
    ]
    weak var controller: LCTabBarController?

    @objc func select(_ call: CAPPluginCall) {
        let tab = call.getString("tab") ?? "cities"
        DispatchQueue.main.async {
            self.controller?.select(tab)
            call.resolve()
        }
    }

    @objc func setHidden(_ call: CAPPluginCall) {
        let hidden = call.getBool("hidden") ?? false
        DispatchQueue.main.async {
            self.controller?.setBarHidden(hidden)
            call.resolve()
        }
    }
}

extension UIColor {
    /// The page background: cream (#F7F4EF) in light mode, #070D1F in dark mode.
    static let lcBackground = UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.027, green: 0.051, blue: 0.122, alpha: 1)
            : UIColor(red: 0.969, green: 0.957, blue: 0.937, alpha: 1)
    }
}
