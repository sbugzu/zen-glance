import { useEffect, useRef, useState } from "react"

export default function ProxyPage() {
    const [url, setUrl] = useState("")
    const iframeRef = useRef<HTMLIFrameElement>(null)

    useEffect(() => {
        const queryUrl = new URLSearchParams(window.location.search).get("url")
        if (queryUrl) {
            // Append zg_preview so that the target's CSP headers get stripped by DNR
            const targetUrl = new URL(queryUrl)
            targetUrl.searchParams.set("zg_preview", Date.now().toString())
            setUrl(targetUrl.toString())
        }

        // Forward messages from the nested iframe out to the host page
        const onMessage = (e: MessageEvent) => {
            // Only forward if it comes from our nested iframe to avoid infinite loops
            if (e.source === iframeRef.current?.contentWindow) {
                window.parent.postMessage(e.data, "*")
            } else if (e.source === window.parent && (e.data?.type === "GLANCE_BACK" || e.data?.type === "GLANCE_FORWARD")) {
                iframeRef.current?.contentWindow?.postMessage(e.data, "*")
            }
        }
        window.addEventListener("message", onMessage)

        // Let parents close the proxy on Escape
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                window.parent.postMessage({ type: "GLANCE_CLOSE_REQUEST" }, "*")
            }
        }
        window.addEventListener("keydown", onKey)

        return () => {
            window.removeEventListener("message", onMessage)
            window.removeEventListener("keydown", onKey)
        }
    }, [])

    return (
        <div style={{ margin: 0, padding: 0, overflow: 'hidden', width: '100vw', height: '100vh', backgroundColor: 'transparent' }}>
            <style>
                {`
                    body { margin: 0; padding: 0; overflow: hidden; background: transparent; }
                `}
            </style>
            {url && <iframe
                ref={iframeRef}
                src={url}
                style={{ width: "100%", height: "100%", border: "none" }}
                title="Zen Glance Proxy Inner"
            />}
        </div>
    )
}
