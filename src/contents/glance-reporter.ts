import type { PlasmoCSConfig } from "plasmo"

export const config: PlasmoCSConfig = {
    matches: ["https://*/*", "http://*/*"],
    all_frames: true,   // runs inside the glance iframe too
    run_at: "document_start"
}

// Only act when running inside a sub-frame (not the top-level page)
if (window !== window.top) {
    const report = () => {
        try {
            window.parent.postMessage(
                {
                    type: "GLANCE_FRAME_URL",
                    url: location.href,
                    title: document.title
                },
                "*"
            )
        } catch {
            // parent may be cross-origin — postMessage itself is always allowed
        }
    }

    // Report as soon as possible
    if (document.readyState === "complete") {
        report()
    } else {
        window.addEventListener("load", report)
    }

    // Also report on DOMContentLoaded to catch earlier title availability
    window.addEventListener("DOMContentLoaded", report)

    // Watch for SPA title changes (document.title = "..." or <title> mutations)
    const watchTitle = () => {
        const titleEl = document.querySelector("title")
        if (!titleEl) return
        new MutationObserver(report).observe(titleEl, {
            childList: true,
            characterData: true,
            subtree: true
        })
    }

    if (document.readyState === "loading") {
        window.addEventListener("DOMContentLoaded", watchTitle)
    } else {
        watchTitle()
    }

    // Watch for SPA client-side navigation (hash changes, history API)
    window.addEventListener("hashchange", report)
    window.addEventListener("popstate", report)

    // Patch history.pushState / replaceState for frameworks that use them
    const patchHistory = (method: "pushState" | "replaceState") => {
        const orig = history[method].bind(history)
        history[method] = function (...args) {
            const result = orig(...args)
            report()
            return result
        }
    }
    patchHistory("pushState")
    patchHistory("replaceState")

    // Intercept clicks on links inside the iframe to bypass the host page's frame-src CSP.
    // By having the parent content script (glance.tsx) reassign the iframe src, we bypass
    // the parent document's frame-src restriction that would normally block the iframe from
    // navigating itself to a cross-origin URL.
    document.addEventListener("click", (e: MouseEvent) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
        if (e.button !== 0) return

        let node = (e.composedPath ? e.composedPath()[0] : e.target) as Element | null
        while (node && node.tagName !== "BODY") {
            if (node instanceof HTMLAnchorElement) {
                if (!node.href ||
                    node.href.startsWith("javascript:") ||
                    node.href.startsWith("mailto:") ||
                    node.href.startsWith("tel:") ||
                    node.href.startsWith("#") ||
                    node.hasAttribute("download") ||
                    node.target === "_blank"
                ) {
                    return
                }

                try {
                    const u = new URL(node.href)
                    if (u.origin === location.origin && u.pathname === location.pathname && u.hash) {
                        return
                    }
                } catch {
                    return
                }

                // Strictly intercept and stop propagation BEFORE React/Next/Docusaurus
                // SPA routers can handle it, forcing a secure load via the extension.
                e.preventDefault()
                e.stopPropagation()

                try {
                    window.parent.postMessage({
                        type: "GLANCE_NAVIGATE",
                        url: node.href
                    }, "*")
                } catch { }

                return
            }
            node = node.parentElement
        }
    }, true) // <-- MUST BE TRUE (Capture phase) to beat SPA click handlers!

    // Also forward Escape and Refresh keypresses to the parent
    window.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key === "Escape") {
            try {
                window.parent.postMessage({ type: "GLANCE_CLOSE_REQUEST" }, "*")
            } catch { }
        } else if (((e.key === "r" || e.key === "R") && (e.metaKey || e.ctrlKey)) || e.key === "F5") {
            e.preventDefault()
            e.stopPropagation()
            try {
                window.parent.postMessage({ type: "GLANCE_REFRESH_REQUEST" }, "*")
            } catch { }
        }
    }, true)

    // Handle back/forward navigation from the container
    window.addEventListener("message", (e: MessageEvent) => {
        if (e.data?.type === "GLANCE_BACK") {
            try { history.back() } catch { }
        } else if (e.data?.type === "GLANCE_FORWARD") {
            try { history.forward() } catch { }
        }
    })
}
