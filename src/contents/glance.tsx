import cssText from "data-text:~/contents/glance.css"
import type { PlasmoCSConfig, PlasmoGetShadowHostId } from "plasmo"
import { useCallback, useEffect, useRef, useState } from "react"

export const config: PlasmoCSConfig = {
    matches: ["https://*/*", "http://*/*"],
    all_frames: false
}

export const getShadowHostId: PlasmoGetShadowHostId = () => "zen-glance-host"

export const getStyle = () => {
    const style = document.createElement("style")
    style.textContent = cssText
    return style
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface GlanceState {
    visible: boolean
    url: string
}

const CLOSED: GlanceState = { visible: false, url: "" }

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getAnchorFromEvent(e: MouseEvent): HTMLAnchorElement | null {
    let node = (e.composedPath ? e.composedPath()[0] : e.target) as Element | null
    while (node && node.tagName !== "BODY") {
        if (node instanceof HTMLAnchorElement) return node
        node = node.parentElement
    }
    return null
}

function isValidGlanceTarget(anchor: HTMLAnchorElement): boolean {
    const href = anchor.href
    if (!href) return false
    if (
        href.startsWith("mailto:") ||
        href.startsWith("tel:") ||
        href.startsWith("javascript:") ||
        href.startsWith("#")
    )
        return false
    if (anchor.hasAttribute("download")) return false
    try {
        const url = new URL(href)
        if (
            url.origin === window.location.origin &&
            url.pathname === window.location.pathname &&
            url.hash
        )
            return false
    } catch {
        return false
    }
    return true
}

function safeHostname(url: string): string {
    try { return new URL(url).hostname } catch { return url }
}

function safePath(url: string): string {
    try { return new URL(url).pathname } catch { return "" }
}

// ─── Component ────────────────────────────────────────────────────────────────

function GlancePanel() {
    const [state, setState] = useState<GlanceState>(CLOSED)
    const [loading, setLoading] = useState(false)
    const [iframeError, setIframeError] = useState(false)
    const [enabled, setEnabled] = useState(true)
    const [pageTitle, setPageTitle] = useState("")
    // Tracks the ACTUAL current URL inside the iframe (updated by in-iframe navigation)
    const [currentDisplayUrl, setCurrentDisplayUrl] = useState("")
    const [escConfirm, setEscConfirm] = useState(false)
    const [iframeSrcUrl, setIframeSrcUrl] = useState("about:blank")

    const iframeRef = useRef<HTMLIFrameElement>(null)
    const errorBtnRef = useRef<HTMLButtonElement>(null)
    const spaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const reporterPingedRef = useRef(false)
    const watchdogTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const escConfirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    useEffect(() => {
        if (!state.visible) setEscConfirm(false)
    }, [state.visible])

    const closePanel = useCallback(() => {
        if (spaTimerRef.current) clearTimeout(spaTimerRef.current)
        if (escConfirmTimerRef.current) clearTimeout(escConfirmTimerRef.current)
        reporterPingedRef.current = false
        setState(CLOSED)
        setEscConfirm(false)
        setLoading(false)
        setIframeError(false)
        setPageTitle("")
        setCurrentDisplayUrl("")
        if (iframeRef.current) iframeRef.current.src = "about:blank"
        setIframeSrcUrl("about:blank")
        // Tell background to remove the per-tab session rule
        chrome.runtime.sendMessage({ type: "GLANCE_CLOSED" }, () => {
            if (chrome.runtime.lastError) { /* ignore */ }
        })
    }, [])

    const requestClose = useCallback(() => {
        if (escConfirm) {
            closePanel()
        } else {
            setEscConfirm(true)
            if (escConfirmTimerRef.current) clearTimeout(escConfirmTimerRef.current)
            escConfirmTimerRef.current = setTimeout(() => {
                setEscConfirm(false)
            }, 2000)
        }
    }, [escConfirm, closePanel])

    // ── Fake Loading Progress ───────────────────────────────────────────────────
    // Intentionally removed per request. Wait and error handling is now purely behind-the-scenes.

    useEffect(() => {
        if (loading) {
            // GLOBAL WATCHDOG: Catch blocked:other and networking hangs
            if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current)
            watchdogTimerRef.current = setTimeout(() => {
                if (!reporterPingedRef.current) {
                    setIframeError(true)
                    setLoading(false)
                }
            }, 15000)
        } else {
            if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current)
        }
        return () => {
            if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current)
        }
    }, [loading])

    // ── Load enabled state ──────────────────────────────────────────────────────
    useEffect(() => {
        chrome.runtime.sendMessage({ type: "GET_ENABLED" }, (res) => {
            if (chrome.runtime.lastError) return
            if (res?.enabled !== undefined) setEnabled(res.enabled)
        })
        const listener = (msg: { type: string; enabled?: boolean }) => {
            if (msg.type === "GLANCE_TOGGLE" && msg.enabled !== undefined)
                setEnabled(msg.enabled)
        }
        chrome.runtime.onMessage.addListener(listener)
        return () => chrome.runtime.onMessage.removeListener(listener)
    }, [])


    // ── Listen for URL/title reports from the in-frame reporter script ──────────
    // glance-reporter.ts runs inside the glance iframe and posts GLANCE_FRAME_URL
    // messages whenever the URL or title changes (load, SPA nav, pushState, etc.)
    useEffect(() => {
        if (!state.visible) return

        const onMessage = (e: MessageEvent) => {
            if (!e.data) return

            // Ensure the message comes from either the direct iframe (or the proxy iframe forwarding it)
            // But verify it's a message we actually care about
            if (e.data.type === "GLANCE_FRAME_URL") {
                // Heartbeat received! We know the inner page is rendering alive.
                reporterPingedRef.current = true
                setLoading(false)

                const { url, title } = e.data as { url?: string; title?: string }
                if (url && url !== "about:blank") setCurrentDisplayUrl(url)
                if (title && title.trim()) setPageTitle(title.trim())
            } else if (e.data.type === "GLANCE_NAVIGATE") {
                const { url } = e.data
                if (url) {
                    // Bounce the navigation request through the background script.
                    // This severs the execution context from the "tainted" postMessage,
                    // allowing us to update the iframe src without violating Chrome's
                    // strict frame-src CSP restrictions, while keeping the same iframe
                    // DOM node so that inner browser history (swipe back) works natively!
                    chrome.runtime.sendMessage({ type: "ZG_BOUNCE_NAVIGATE", url })
                }
            } else if (e.data.type === "GLANCE_CLOSE_REQUEST") {
                requestClose()
            } else if (e.data.type === "GLANCE_REFRESH_REQUEST") {
                setLoading(true)
                setIframeError(false)
                if (iframeRef.current) {
                    const temp = iframeRef.current.src
                    if (!temp || temp === "about:blank") return
                    iframeRef.current.src = "about:blank"
                    setTimeout(() => {
                        if (iframeRef.current) iframeRef.current.src = temp
                    }, 50)
                }
            }
        }

        window.addEventListener("message", onMessage)
        return () => window.removeEventListener("message", onMessage)
    }, [state.visible, requestClose])

    // ── Title helper ────────────────────────────────────────────────────────────
    const fetchTitleFromBg = useCallback((url: string) => {
        if (!url || url === "about:blank") return
        chrome.runtime.sendMessage({ type: "FETCH_TITLE", url }, (res) => {
            if (chrome.runtime.lastError) return
            if (res?.title) setPageTitle(res.title)
        })
    }, [])

    // ── Initial setup when glance opens ────────────────────────────────────────
    useEffect(() => {
        if (!state.url || !state.visible) {
            setPageTitle("")
            setCurrentDisplayUrl("")
            return
        }
        setPageTitle("")
        setCurrentDisplayUrl(state.url) // start with the clicked URL
        fetchTitleFromBg(state.url)     // fast static-HTML title fetch
    }, [state.url, state.visible, fetchTitleFromBg])

    // ── Handle Bounced Navigation ──────────────────────────────────────────────
    // The background script bounces ZG_BOUNCE_NAVIGATE back to us as ZG_DO_NAVIGATE.
    // Handling it here originates from a pure extension context, appeasing CSP.
    useEffect(() => {
        const onExtMessage = (msg: any) => {
            if (msg.type === "ZG_DO_NAVIGATE" && msg.url) {
                const { url } = msg
                reporterPingedRef.current = false
                setIframeError(false)
                setLoading(true)
                setCurrentDisplayUrl("")
                setPageTitle("")
                setState({ visible: true, url })

                const proxyUrl = chrome.runtime.getURL("tabs/proxy.html")
                setIframeSrcUrl(`${proxyUrl}?url=${encodeURIComponent(url)}`)
            }
        }
        chrome.runtime.onMessage.addListener(onExtMessage)
        return () => chrome.runtime.onMessage.removeListener(onExtMessage)
    }, [])

    // ── Cmd+Click interception ──────────────────────────────────────────────────
    useEffect(() => {
        if (!enabled) return
        const onClick = (e: MouseEvent) => {
            if (!e.metaKey && !e.ctrlKey) return
            const anchor = getAnchorFromEvent(e)
            if (!anchor || !isValidGlanceTarget(anchor)) return
            e.preventDefault()
            e.stopPropagation()
            const targetUrl = anchor.href
            reporterPingedRef.current = false
            setIframeError(false)
            setLoading(true)
            setPageTitle("")
            setCurrentDisplayUrl("")
            setState({ visible: true, url: targetUrl })
            // Load via our extension proxy page to completely bypass
            // the host page's SPA routing locks and CSP restrictions.
            const proxyUrl = chrome.runtime.getURL("tabs/proxy.html")
            setIframeSrcUrl(`${proxyUrl}?url=${encodeURIComponent(targetUrl)}`)
            // Fire-and-forget: add a per-tab session rule as an extra safety net.
            chrome.runtime.sendMessage({ type: "GLANCE_OPENED" }, () => {
                if (chrome.runtime.lastError) { /* ignore — global rule is the primary mechanism */ }
            })
        }
        document.addEventListener("click", onClick, true)
        return () => document.removeEventListener("click", onClick, true)
    }, [enabled])
    // ── Shortcuts: Escape & Refresh ─────────────────────────────────────────────
    useEffect(() => {
        if (!state.visible) return
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.preventDefault()
                requestClose()
            } else if (((e.key === "r" || e.key === "R") && (e.metaKey || e.ctrlKey)) || e.key === "F5") {
                // When glance is open, refresh intercepts the browser reload 
                // and just reloads the glance iframe instead.
                e.preventDefault()
                e.stopPropagation()
                setLoading(true)
                setIframeError(false)
                if (iframeRef.current) {
                    const temp = iframeRef.current.src
                    if (!temp || temp === "about:blank") return
                    iframeRef.current.src = "about:blank"
                    setTimeout(() => {
                        if (iframeRef.current) iframeRef.current.src = temp
                    }, 50)
                }
            }
        }
        window.addEventListener("keydown", onKey, true)
        return () => window.removeEventListener("keydown", onKey, true)
    }, [state.visible, requestClose])

    const openInNewTab = useCallback(() => {
        if (spaTimerRef.current) clearTimeout(spaTimerRef.current)
        // Use the actual current URL (may differ from state.url after in-iframe nav)
        let urlToOpen = currentDisplayUrl || state.url

        // Strip out the zg_preview parameter so the opened tab is clean
        try {
            const temp = new URL(urlToOpen)
            temp.searchParams.delete("zg_preview")
            urlToOpen = temp.toString()
        } catch { }

        setState((s) => {
            if (urlToOpen || s.url)
                window.open(urlToOpen || s.url, "_blank", "noopener,noreferrer")
            return CLOSED
        })
        setLoading(false)
        setIframeError(false)
        setPageTitle("")
        setCurrentDisplayUrl("")
        if (iframeRef.current) iframeRef.current.src = "about:blank"
        chrome.runtime.sendMessage({ type: "GLANCE_CLOSED" }, () => {
            if (chrome.runtime.lastError) { /* ignore */ }
        })
    }, [currentDisplayUrl, state.url])

    // ── Listen for CSP blocks (host page restricts frame-src) ───────────────────
    useEffect(() => {
        if (!state.visible || iframeSrcUrl === "about:blank") return

        const onCspViolation = (e: SecurityPolicyViolationEvent) => {
            const dir = e.violatedDirective
            if (dir.includes("frame-src") || dir.includes("child-src") || dir.includes("default-src") || dir.includes("frame-ancestors")) {
                // If frame-ancestors is the violated directive, it often means the TARGET page
                // is throwing the CSP block, or the host page is blocking the specific URL payload.
                try {
                    const blockedOrigin = new URL(e.blockedURI).origin
                    const targetOrigin = new URL(iframeSrcUrl).origin
                    if (blockedOrigin === targetOrigin || iframeSrcUrl.startsWith(e.blockedURI) || dir.includes("frame-ancestors")) {
                        setIframeError(true)
                        setLoading(false)
                        reporterPingedRef.current = false
                        if (spaTimerRef.current) clearTimeout(spaTimerRef.current)
                        if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current)
                    }
                } catch {
                    if (dir.includes("frame-ancestors") || (e.blockedURI && iframeSrcUrl.includes(e.blockedURI))) {
                        setIframeError(true)
                        setLoading(false)
                        reporterPingedRef.current = false
                        if (spaTimerRef.current) clearTimeout(spaTimerRef.current)
                        if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current)
                    }
                }
            }
        }

        document.addEventListener("securitypolicyviolation", onCspViolation)
        return () => document.removeEventListener("securitypolicyviolation", onCspViolation)
    }, [state.visible, iframeSrcUrl])

    // ── Pull focus from blocked iframe ──────────────────────────────────────────
    useEffect(() => {
        if (iframeError && state.visible) {
            // Iframe couldn't load, so our injected ESC-listener didn't run.
            // Focus is trapped in the browser's blocked frame. Pull it back to our button.
            // Using a short timeout ensures the element is fully rendered and interactable.
            const t = setTimeout(() => {
                if (errorBtnRef.current) errorBtnRef.current.focus()
            }, 50)
            return () => clearTimeout(t)
        }
    }, [iframeError, state.visible])

    // ── Iframe load ─────────────────────────────────────────────────────────────
    const onIframeLoad = useCallback(() => {
        setLoading(false)
        if (spaTimerRef.current) clearTimeout(spaTimerRef.current)

        const iframe = iframeRef.current
        if (!iframe) return

        // If the iframe loaded about:blank, ignore
        const iframeSrcAtLoad = iframe.src
        if (!iframeSrcAtLoad || iframeSrcAtLoad === "about:blank") return

        // Watchdog check for broken/error pages. If the iframe loaded but we 
        // didn't hear back from glance-reporter.ts within specified time, it's a dead page 
        // (e.g. adblocker empty frame, or chrome-error://)
        spaTimerRef.current = setTimeout(() => {
            if (!reporterPingedRef.current) {
                setLoading(false)
                setIframeError(true)
            } else {
                // Background fetch fallback
                // The URL displayed might be the proxy URL temporarily if the reporter hasn't
                // relayed the final URL yet. Use state.url as fallback.
                let urlToFetch = currentDisplayUrl || state.url
                try {
                    // Try to unroll the proxy URL if it got stuck in state
                    const u = new URL(urlToFetch)
                    if (u.protocol === "chrome-extension:" && u.pathname.endsWith("/proxy.html")) {
                        urlToFetch = u.searchParams.get("url") || state.url
                    }
                } catch { }

                if (!pageTitle && urlToFetch && urlToFetch !== "about:blank") {
                    fetchTitleFromBg(urlToFetch)
                }
            }
        }, 8000)

        // Give it a best effort attempt to grab same-origin title immediately
        try {
            const doc = iframe.contentDocument
            if (doc) {
                // If we are looking at the proxy, the real document is one layer deeper
                const innerIframe = doc.querySelector("iframe")
                if (innerIframe) {
                    const innerDoc = innerIframe.contentDocument
                    if (innerDoc) {
                        if (innerDoc.URL && innerDoc.URL !== "about:blank") setCurrentDisplayUrl(innerDoc.URL)
                        if (innerDoc.title) setPageTitle(innerDoc.title)
                    }
                } else {
                    if (doc.URL && doc.URL !== "about:blank" && !doc.URL.includes("chrome-extension://")) setCurrentDisplayUrl(doc.URL)
                    if (doc.title) setPageTitle(doc.title)
                }
            }
        } catch { /* Normal for cross-origin frames */ }

    }, [state.url, currentDisplayUrl, pageTitle, fetchTitleFromBg])

    const onIframeError = useCallback(() => {
        setLoading(false)
        setIframeError(true)
    }, [])

    const isVisible = state.visible && enabled

    // Use current navigated URL for display when available
    // Attempt to parse out the original URL if we got stuck on the proxy URL
    let displayUrl = currentDisplayUrl || state.url
    try {
        const u = new URL(displayUrl)
        if (u.protocol === "chrome-extension:" && u.pathname.endsWith("/proxy.html")) {
            displayUrl = u.searchParams.get("url") || state.url
        }
    } catch { }

    const displayHost = safeHostname(displayUrl)
    const displayPath = safePath(displayUrl)

    return (
        <>
            {/* Backdrop */}
            <div
                className={`glance-backdrop ${isVisible ? "glance-backdrop--visible" : ""}`}
                onClick={closePanel}
                aria-hidden="true"
            />

            {/* Panel */}
            <div
                className={`glance-panel ${isVisible ? "glance-panel--visible" : "glance-panel--hidden"}`}
                role="dialog"
                aria-modal="true"
                aria-label="Zen Glance preview">

                <div className="glance-header">
                    <div className="glance-favicon">
                        {displayUrl && (
                            <img
                                src={`https://www.google.com/s2/favicons?domain=${displayHost}&sz=32`}
                                alt=""
                                width={16}
                                height={16}
                                onError={(e) => { ; (e.target as HTMLImageElement).style.display = "none" }}
                            />
                        )}
                    </div>

                    <div 
                        className="glance-title-group"
                        title="Click to copy link"
                        onClick={(e) => {
                            e.preventDefault();
                            if (displayUrl) {
                                navigator.clipboard.writeText(displayUrl);
                                const originalTitle = pageTitle;
                                setPageTitle("Copied!");
                                setTimeout(() => {
                                    setPageTitle(prev => prev === "Copied!" ? originalTitle : prev);
                                }, 1500);
                            }
                        }}
                    >
                        {pageTitle ? (
                            <span className="glance-page-title">{pageTitle}</span>
                        ) : (
                            <span className="glance-host">{displayHost}</span>
                        )}
                        <span className="glance-url-bar">
                            {displayHost}{displayPath !== "/" ? displayPath : ""}
                        </span>
                    </div>

                    <div className="glance-actions">
                        <button className="glance-btn" title="Go back" onClick={(e) => {
                            e.preventDefault()
                            if (iframeRef.current?.contentWindow) {
                                iframeRef.current.contentWindow.postMessage({ type: "GLANCE_BACK" }, "*")
                            }
                        }} aria-label="Go back">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                <line x1="19" y1="12" x2="5" y2="12" />
                                <polyline points="12 19 5 12 12 5" />
                            </svg>
                        </button>
                        <button className="glance-btn" title="Go forward" onClick={(e) => {
                            e.preventDefault()
                            if (iframeRef.current?.contentWindow) {
                                iframeRef.current.contentWindow.postMessage({ type: "GLANCE_FORWARD" }, "*")
                            }
                        }} aria-label="Go forward">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                <line x1="5" y1="12" x2="19" y2="12" />
                                <polyline points="12 5 19 12 12 19" />
                            </svg>
                        </button>
                        <button className="glance-btn" title="Refresh preview" onClick={(e) => {
                            e.preventDefault()
                            setLoading(true)
                            setIframeError(false)
                            if (iframeRef.current) {
                                const temp = iframeRef.current.src
                                if (!temp || temp === "about:blank") return
                                iframeRef.current.src = "about:blank"
                                setTimeout(() => {
                                    if (iframeRef.current) iframeRef.current.src = temp
                                }, 50)
                            }
                        }} aria-label="Refresh preview">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="23 4 23 10 17 10" />
                                <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                            </svg>
                        </button>
                        <button className="glance-btn" title="Open in new tab" onClick={openInNewTab} aria-label="Open in new tab">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                                <polyline points="15 3 21 3 21 9" />
                                <line x1="10" y1="14" x2="21" y2="3" />
                            </svg>
                        </button>
                        <button
                            className={`glance-btn glance-close ${escConfirm ? "glance-close--confirm" : ""}`}
                            title={escConfirm ? "Press Esc again to close" : "Close"}
                            onClick={closePanel}
                            aria-label="Close">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                                <line x1="18" y1="6" x2="6" y2="18" />
                                <line x1="6" y1="6" x2="18" y2="18" />
                            </svg>
                        </button>
                    </div>
                </div>

                <div className="glance-body">
                    {iframeError && (
                        <div className="glance-error">
                            <div className="glance-error-icon">🔒</div>
                            <p>This page can't be previewed</p>
                            <button ref={errorBtnRef} className="glance-open-btn" onClick={openInNewTab}>Open in new tab ↗</button>
                        </div>
                    )}
                    {/* No sandbox attribute: allow-scripts + allow-same-origin together
                        already bypass sandbox protections (Chrome warns about this).
                        Security boundary = browser same-origin policy + our DNR rules
                        that strip X-Frame-Options and CSP response headers. */}
                    <iframe
                        ref={iframeRef}
                        src={iframeSrcUrl}
                        title={pageTitle || displayHost || "Zen Glance preview"}
                        className="glance-iframe"
                        style={{ opacity: iframeError ? 0 : 1, pointerEvents: (!isVisible || iframeError) ? "none" : "auto" }}
                        onLoad={onIframeLoad}
                        onError={onIframeError}
                    />
                </div>

                <div className="glance-footer">
                    <span><kbd>⌘</kbd><kbd>Click</kbd> any link</span>
                    <span className="glance-footer-sep">·</span>
                    <kbd>Esc</kbd><span> to close</span>
                    <span className="glance-footer-sep">·</span>
                    <button className="glance-link-btn" onClick={openInNewTab}>Open in new tab ↗</button>
                </div>
            </div>
        </>
    )
}

export default GlancePanel
